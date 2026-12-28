"use strict";

/** @type {import('sequelize-cli').Migration} */
module.exports = {
  async up(queryInterface, Sequelize) {
    await queryInterface.createTable("idempotency_keys", {
      id: { type: Sequelize.INTEGER, primaryKey: true, autoIncrement: true, allowNull: false },
      user_id: {
        type: Sequelize.INTEGER,
        allowNull: false,
        references: { model: "users", key: "id" },
        onUpdate: "CASCADE",
        onDelete: "CASCADE",
      },
      idempotency_key: { type: Sequelize.STRING(255), allowNull: false },
      // sha256 of the request body: the same key with a different body is a
      // client bug, and answering it with the stored response would be a lie.
      request_hash: { type: Sequelize.CHAR(64), allowNull: false },
      status: {
        type: Sequelize.ENUM("in_progress", "completed"),
        allowNull: false,
        defaultValue: "in_progress",
      },
      response_status: { type: Sequelize.SMALLINT.UNSIGNED, allowNull: true },
      response_body: { type: Sequelize.TEXT, allowNull: true },
      created_at: { allowNull: false, type: Sequelize.DATE },
      updated_at: { allowNull: false, type: Sequelize.DATE },
    });

    // The whole mechanism: one row per key per user, enforced by the database.
    await queryInterface.addIndex("idempotency_keys", ["user_id", "idempotency_key"], {
      unique: true,
      name: "idempotency_keys_user_key_unique",
    });

    // For clearing rows older than the retention window.
    await queryInterface.addIndex("idempotency_keys", ["created_at"], {
      name: "idempotency_keys_created_at",
    });
  },

  async down(queryInterface) {
    await queryInterface.dropTable("idempotency_keys");
  },
};
