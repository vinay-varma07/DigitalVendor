
require("dotenv").config();

const express = require("express");
const cors = require("cors");
const mysql = require("mysql2/promise");

const app = express();
const PORT = process.env.PORT || 5000;

// Middleware
const allowedOrigins = [
  "https://digital-vendor-alpha.vercel.app"
];

app.use(cors({
  origin: allowedOrigins,
  credentials: true,
  methods: ["GET", "POST", "PUT", "DELETE", "OPTIONS"],
  allowedHeaders: ["Content-Type", "Authorization"]
}));

app.options("*", cors());
app.use(express.json({ limit: "2mb" }));

// Check required environment variables
const requiredEnv = [
  "DB_HOST",
  "DB_PORT",
  "DB_USER",
  "DB_PASSWORD",
  "DB_NAME"
];

for (const key of requiredEnv) {
  if (!process.env[key]) {
    throw new Error(`Missing environment variable: ${key}`);
  }
}

// TiDB Cloud Connection
const pool = mysql.createPool({
  host: process.env.DB_HOST,
  port: Number(process.env.DB_PORT),
  user: process.env.DB_USER,
  password: process.env.DB_PASSWORD,
  database: process.env.DB_NAME,

  ssl: {
    minVersion: "TLSv1.2"
  },

  waitForConnections: true,
  connectionLimit: 10,
  queueLimit: 0
});

// Health Check
app.get("/api/health", async (req, res) => {
  try {
    await pool.query("SELECT 1");

    res.json({
      ok: true,
      message: "DigitalVendor API is running"
    });
  } catch (e) {
    console.error("Database error:", e.message);

    res.status(500).json({
      ok: false,
      message: "Database connection failed",
      error: e.message
    });
  }
});

// Routes
require("./routes/auth")(app, pool);
require("./routes/shop")(app, pool);
require("./routes/products")(app, pool);
require("./routes/orders")(app, pool);
require("./routes/dashboard")(app, pool);

// Error Handler
app.use((err, req, res, next) => {
  console.error(err);

  res.status(500).json({
    message: err.message || "Server error"
  });
});

// Start Server
app.listen(PORT, () => {
  console.log(`DigitalVendor backend running on port ${PORT}`);
});
