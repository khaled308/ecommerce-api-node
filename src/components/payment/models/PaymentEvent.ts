import { DataTypes, Model } from "sequelize";
import sequelize from "../../../db";

// declare, not public: a class field would shadow Sequelize's getters.
class PaymentEvent extends Model {
  declare id: number;
  declare provider: string;
  declare providerOrderId: string;
  declare providerTransactionId: string | null;
  declare orderId: number;
  declare amountCents: number;
  declare status: string;
  declare readonly createdAt: Date;
  declare readonly updatedAt: Date;
}

PaymentEvent.init(
  {
    id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
    provider: { type: DataTypes.STRING(32), allowNull: false },
    providerOrderId: { type: DataTypes.STRING(64), allowNull: false, field: "provider_order_id" },
    providerTransactionId: {
      type: DataTypes.STRING(64),
      allowNull: true,
      field: "provider_transaction_id",
    },
    orderId: { type: DataTypes.INTEGER, allowNull: false, field: "order_id" },
    amountCents: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0, field: "amount_cents" },
    status: { type: DataTypes.STRING(16), allowNull: false, defaultValue: "initiated" },
  },
  { sequelize, tableName: "payment_events", underscored: true }
);

export default PaymentEvent;
