import { Sequelize } from "sequelize";
import config from "./config";

const sequelize = new Sequelize({
  dialect: "mysql",
  host: config.mysqlHost,
  port: parseInt(config.mysqlPort),
  username: config.mysqlUser,
  password: config.mysqlPassword,
  database: config.mysqlDatabase,
  logging: false,
  // One connection per process is what the deployed serverless function wants.
  // A long-running server can raise it with DB_POOL_MAX.
  pool: { max: Number(process.env.DB_POOL_MAX || 1), min: 0, idle: 10000, acquire: 30000 },
});

export default sequelize;
