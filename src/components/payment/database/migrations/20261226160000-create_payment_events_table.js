"use strict";

/** @type {import('sequelize-cli').Migration} */
module.exports = {
  async up(queryInterface, Sequelize) {
    await queryInterface.createTable("payment_events", {
      id: { type: Sequelize.INTEGER, primaryKey: true, autoIncrement: true, allowNull: false },
      provider: { type: Sequelize.STRING(32), allowNull: false },
      provider_order_id: { type: Sequelize.STRING(64), allowNull: false },
      provider_transaction_id: { type: Sequelize.STRING(64), allowNull: true },
      order_id: {
        type: Sequelize.INTEGER,
        allowNull: false,
        references: { model: "orders", key: "id" },
        onUpdate: "CASCADE",
        onDelete: "CASCADE",
      },
      amount_cents: { type: Sequelize.INTEGER, allowNull: false, defaultValue: 0 },
      status: { type: Sequelize.STRING(16), allowNull: false, defaultValue: "initiated" },
      created_at: { allowNull: false, type: Sequelize.DATE },
      updated_at: { allowNull: false, type: Sequelize.DATE },
    });

    // One row per provider transaction: a replayed callback cannot apply twice.
    await queryInterface.addIndex("payment_events", ["provider", "provider_transaction_id"], {
      unique: true,
      name: "payment_events_provider_transaction_unique",
    });
    await queryInterface.addIndex("payment_events", ["provider", "provider_order_id"], {
      name: "payment_events_provider_order",
    });
  },

  async down(queryInterface) {
    await queryInterface.dropTable("payment_events");
  },
};
