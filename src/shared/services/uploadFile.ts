import cloudinary from "../utils/cloudinary";
import { Request } from "express";
import { Readable } from "stream";
import crypto from "crypto";
import fs from "fs/promises";
import path from "path";
import config from "../../config";

// Files that never reach Cloudinary land here, and server.ts serves this folder
// at /uploads.
const UPLOAD_DIR = path.join(__dirname, "..", "..", "..", "public", "uploads");

const EXTENSIONS: Record<string, string> = {
  "image/jpeg": ".jpg",
  "image/png": ".png",
  "image/webp": ".webp",
};

export const cloudinaryConfigured = (): boolean =>
  Boolean(
    config.cloudinaryCloudName && config.cloudinaryApiKey && config.cloudinarySecret
  );

function uploadToCloudinary(req: Request) {
  const file = req.file!;

  return new Promise<{ secure_url?: string }>((resolve, reject) => {
    const writeStream = cloudinary.uploader.upload_stream(
      { folder: "shop-api" },
      (error, result) => {
        if (result) {
          resolve(result);
        } else {
          reject(error);
        }
      }
    );

    const readStream = new Readable({
      read() {
        this.push(file.buffer);
        this.push(null);
      },
    });

    readStream.pipe(writeStream);
  });
}

// No credentials, or Cloudinary refused the upload: keep the file on this
// machine instead. The URL is relative so it works on whatever host serves the
// app, and it is what the product row stores.
async function storeLocally(req: Request): Promise<string> {
  const file = req.file!;

  await fs.mkdir(UPLOAD_DIR, { recursive: true });

  const name = `${Date.now()}-${crypto.randomBytes(6).toString("hex")}${
    EXTENSIONS[file.mimetype] || ""
  }`;
  await fs.writeFile(path.join(UPLOAD_DIR, name), file.buffer);

  return `/uploads/${name}`;
}

// The image is never a reason to lose a product. A URL sent in the body is used
// as it is; an uploaded file goes to Cloudinary when it is configured and to
// public/uploads when it is not, and a Cloudinary failure falls back the same
// way instead of failing the request.
export default async function resolveImage(
  req: Request
): Promise<string | undefined> {
  const given =
    typeof (req.body as any)?.image === "string"
      ? (req.body as any).image.trim()
      : "";

  if (!req.file) {
    return given || undefined;
  }

  if (cloudinaryConfigured()) {
    try {
      const result = await uploadToCloudinary(req);
      if (result?.secure_url) return result.secure_url;
    } catch (error) {
      console.error(
        "cloudinary upload failed, storing the image locally:",
        (error as Error).message
      );
    }
  }

  return storeLocally(req);
}
