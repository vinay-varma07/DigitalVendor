
require("dotenv").config();

const express = require("express");
const cors = require("cors");
const mysql = require("mysql2/promise");

const app = express();
const PORT = process.env.PORT || 5000;

const allowedOrigins = [
  "https://digital-vendor-alpha.vercel.app",
  "http://localhost:5173",
  "http://localhost:3000"
];

const corsOptions = {
  origin: function (origin, callback) {
    if (!origin || allowedOrigins.includes(origin)) {
      return callback(null, true);
    }

    return callback(new Error("Not allowed by CORS"));
  },

  credentials: true,

  // PATCH ADDED
  methods: [
    "GET",
    "POST",
    "PUT",
    "PATCH",
    "DELETE",
    "OPTIONS"
  ],

  allowedHeaders: [
    "Content-Type",
    "Authorization"
  ]
};

// CORS middleware
app.use(cors(corsOptions));

app.use(express.json({ limit: "2mb" }));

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

// Health check
app.get("/api/health", async (req, res) => {
  try {
    await pool.query("SELECT 1");

    res.status(200).json({
      ok: true,
      message: "DigitalVendor API is running",
      database: "Connected"
    });

  } catch (error) {
    console.error("Database connection error:", error.message);

    res.status(500).json({
      ok: false,
      message: "Database connection failed"
    });
  }
});

// Routes
require("./routes/auth")(app, pool);
require("./routes/shop")(app, pool);
require("./routes/products")(app, pool);
require("./routes/orders")(app, pool);
require("./routes/dashboard")(app, pool);

// 404 handler
app.use((req, res) => {
  res.status(404).json({
    message: "API route not found"
  });
});

// Error handler
app.use((err, req, res, next) => {
  console.error("Server Error:", err.message);

  if (err.message === "Not allowed by CORS") {
    return res.status(403).json({
      message: "CORS policy blocked this request"
    });
  }

  res.status(500).json({
    message: err.message || "Internal server error"
  });
});

app.listen(PORT, () => {
  console.log(`DigitalVendor backend running on port ${PORT}`);
});
