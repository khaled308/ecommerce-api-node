import { Model, DataTypes } from "sequelize";
import sequelize from "../../../db";

// One row per (user, Idempotency-Key). The unique index is the lock: the first
// request to insert the row owns the key, and a concurrent retry loses the race
// on the database rather than on a check-then-insert in application code.
class IdempotencyKey extends Model {
  declare id: number;
  declare userId: number;
  declare key: string;
  declare requestHash: string;
  declare status: "in_progress" | "completed";
  declare responseStatus: number | null;
  declare responseBody: string | null;
  declare createdAt: Date;
  declare updatedAt: Date;
}

IdempotencyKey.init(
  {
    id: {
      type: DataTypes.INTEGER.UNSIGNED,
      autoIncrement: true,
      primaryKey: true,
      allowNull: false,
    },
    userId: {
      type: DataTypes.INTEGER.UNSIGNED,
      field: "user_id",
      allowNull: false,
    },
    key: {
      type: DataTypes.STRING(255),
      field: "idempotency_key",
      allowNull: false,
    },
    requestHash: {
      type: DataTypes.CHAR(64),
      field: "request_hash",
      allowNull: false,
    },
    status: {
      type: DataTypes.ENUM("in_progress", "completed"),
      allowNull: false,
      defaultValue: "in_progress",
    },
    responseStatus: {
      type: DataTypes.SMALLINT.UNSIGNED,
      field: "response_status",
      allowNull: true,
    },
    responseBody: {
      type: DataTypes.TEXT,
      field: "response_body",
      allowNull: true,
    },
    createdAt: {
      type: DataTypes.DATE,
      defaultValue: DataTypes.NOW,
      field: "created_at",
    },
    updatedAt: {
      type: DataTypes.DATE,
      defaultValue: DataTypes.NOW,
      field: "updated_at",
    },
  },
  {
    tableName: "idempotency_keys",
    sequelize,
    timestamps: true,
  }
);

export default IdempotencyKey;
