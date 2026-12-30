import crypto from "crypto";
import IdempotencyKey from "../models/IdempotencyKey";

export interface StoredResponse {
  statusCode: number;
  body: unknown;
}

export type BeginResult =
  | { state: "new" }
  | { state: "replay"; response: StoredResponse }
  | { state: "in_flight" }
  | { state: "mismatch" };

// A retry that arrives while the first request is still running waits this long
// for the stored response before it is told to come back.
const POLL_INTERVAL_MS = 50;
const POLL_TIMEOUT_MS = 2000;

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

class IdempotencyService {
  // The fingerprint is the request that matters: the buyer and the order lines.
  // Lines are sorted so the same order sent in a different array order still
  // counts as the same request.
  fingerprint(userId: number, lines: { productId: number; quantity: number }[]): string {
    const canonical = {
      userId,
      lines: [...lines].sort((a, b) => a.productId - b.productId || a.quantity - b.quantity),
    };

    return crypto.createHash("sha256").update(JSON.stringify(canonical)).digest("hex");
  }

  // A cart checkout is identified by the buyer alone. Its lines are read inside
  // the transaction, and a successful checkout empties the cart, so hashing the
  // lines would make every retry look like a different request.
  cartFingerprint(userId: number): string {
    return crypto
      .createHash("sha256")
      .update(JSON.stringify({ userId, scope: "cart-checkout" }))
      .digest("hex");
  }

  async begin(userId: number, key: string, requestHash: string): Promise<BeginResult> {
    for (let attempt = 0; attempt < 2; attempt += 1) {
      if (await this.tryInsert(userId, key, requestHash)) {
        return { state: "new" };
      }

      const row = await this.waitForRow(userId, key, POLL_TIMEOUT_MS);

      // The owner released the key (its request failed) between our insert and
      // our read: take it over on the second pass.
      if (!row) continue;

      if (String(row.get("requestHash")) !== requestHash) {
        return { state: "mismatch" };
      }

      if (String(row.get("status")) === "completed") {
        return { state: "replay", response: this.storedResponse(row) };
      }

      return { state: "in_flight" };
    }

    return { state: "in_flight" };
  }

  async complete(userId: number, key: string, response: StoredResponse): Promise<void> {
    await IdempotencyKey.update(
      {
        status: "completed",
        responseStatus: response.statusCode,
        responseBody: JSON.stringify(response.body),
      },
      { where: { userId, key } }
    );
  }

  // A request that failed left nothing behind, so the key goes back to the
  // client: a retry is allowed to try again instead of replaying the failure.
  async release(userId: number, key: string): Promise<void> {
    await IdempotencyKey.destroy({ where: { userId, key } });
  }

  private async tryInsert(userId: number, key: string, requestHash: string): Promise<boolean> {
    try {
      await IdempotencyKey.create({ userId, key, requestHash, status: "in_progress" });
      return true;
    } catch (error) {
      if (this.isDuplicate(error)) return false;
      throw error;
    }
  }

  private isDuplicate(error: unknown): boolean {
    const err = error as { name?: string; parent?: { errno?: number; code?: string } };
    return (
      err?.name === "SequelizeUniqueConstraintError" ||
      err?.parent?.errno === 1062 ||
      err?.parent?.code === "ER_DUP_ENTRY"
    );
  }

  private async waitForRow(userId: number, key: string, timeoutMs: number) {
    const deadline = Date.now() + timeoutMs;

    for (;;) {
      const row = await IdempotencyKey.findOne({ where: { userId, key } });
      if (!row) return null;
      if (String(row.get("status")) === "completed") return row;
      if (Date.now() >= deadline) return row;

      await sleep(POLL_INTERVAL_MS);
    }
  }

  private storedResponse(row: IdempotencyKey): StoredResponse {
    const body = row.get("responseBody");

    return {
      statusCode: Number(row.get("responseStatus")) || 200,
      body: typeof body === "string" ? JSON.parse(body) : null,
    };
  }
}

export default new IdempotencyService();
