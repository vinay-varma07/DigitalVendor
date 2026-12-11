
const auth = require("../middleware/auth");

const validStatuses = [
  "NEW",
  "ACCEPTED",
  "PREPARING",
  "READY",
  "DELIVERED"
];

async function getShop(db, vendorId) {
  const [rows] = await db.query(
    "SELECT * FROM shops WHERE vendor_id=?",
    [vendorId]
  );

  return rows[0];
}

module.exports = (app, db) => {

  // =====================================
  // 1. PLACE CUSTOMER ORDER
  // =====================================

  app.post("/api/orders", async (req, res) => {
    let conn;

    try {
      const {
        shopId,
        customerName,
        customerMobile,
        deliveryAddress,
        paymentMethod,
        items
      } = req.body;

      if (
        !shopId ||
        !customerName ||
        !customerMobile ||
        !deliveryAddress ||
        !Array.isArray(items) ||
        !items.length
      ) {
        return res.status(400).json({
          message: "Complete customer and cart details are required"
        });
      }

      conn = await db.getConnection();
      await conn.beginTransaction();

      const [shopRows] = await conn.query(
        "SELECT * FROM shops WHERE id=?",
        [shopId]
      );

      if (!shopRows.length) {
        throw new Error("Shop not found");
      }

      let total = 0;
      const prepared = [];

      // Check products and stock
      for (const item of items) {
        const qty = Number(item.quantity);

        if (!Number.isInteger(qty) || qty < 1) {
          throw new Error("Invalid product quantity");
        }

        const [rows] = await conn.query(
          `SELECT * FROM products
           WHERE id=? AND shop_id=?
           FOR UPDATE`,
          [item.productId, shopId]
        );

        if (!rows.length) {
          throw new Error("Product not found");
        }

        const p = rows[0];

        if (
          qty > p.stock ||
          !p.is_available
        ) {
          throw new Error(`${p.name} has insufficient stock`);
        }

        const subtotal = Number(p.price) * qty;

        total += subtotal;

        prepared.push({
          p,
          qty,
          subtotal
        });
      }

      // Payment details
      const pm = paymentMethod === "UPI" ? "UPI" : "COD";

      const ps = pm === "COD" ? "CASH" : "PENDING";

      // IMPORTANT: Actual TiDB column names
      const [order] = await conn.query(
        `INSERT INTO orders
        (
          shop_id,
          customer_name,
          customer_mobile,
          customer_address,
          payment_method,
          payment_status,
          order_status,
          total_amount
        )
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          shopId,
          customerName,
          customerMobile,
          deliveryAddress,
          pm,
          ps,
          "NEW",
          total
        ]
      );

      // Insert order items and update stock
      for (const x of prepared) {

        await conn.query(
          `INSERT INTO order_items
          (
            order_id,
            product_id,
            product_name,
            price,
            quantity,
            subtotal
          )
          VALUES (?, ?, ?, ?, ?, ?)`,
          [
            order.insertId,
            x.p.id,
            x.p.name,
            x.p.price,
            x.qty,
            x.subtotal
          ]
        );

        const remainingStock = Number(x.p.stock) - x.qty;

        await conn.query(
          `UPDATE products
           SET stock=?,
               is_available=?
           WHERE id=? AND shop_id=?`,
          [
            remainingStock,
            remainingStock > 0 ? 1 : 0,
            x.p.id,
            shopId
          ]
        );
      }

      await conn.commit();

      res.status(201).json({
        message: "Order placed successfully",
        orderId: order.insertId,
        total
      });

    } catch (e) {

      if (conn) {
        await conn.rollback();
      }

      console.error("PLACE ORDER ERROR:", e);

      res.status(400).json({
        message: e.message || "Could not place order"
      });

    } finally {

      if (conn) {
        conn.release();
      }
    }
  });


  // =====================================
  // 2. GET VENDOR ORDERS
  // =====================================

  app.get("/api/orders/vendor", auth, async (req, res) => {
    try {
      const shop = await getShop(db, req.vendor.id);

      if (!shop) {
        return res.json([]);
      }

      const [orders] = await db.query(
        `SELECT
           o.*,
           o.customer_address AS delivery_address,
           o.total_amount AS total,
           o.order_status AS status,
           ROW_NUMBER() OVER (
             ORDER BY o.id ASC
           ) AS vendor_order_number
         FROM orders o
         WHERE o.shop_id=?
         ORDER BY o.created_at DESC, o.id DESC`,
        [shop.id]
      );

      for (const o of orders) {

        const [items] = await db.query(
          "SELECT * FROM order_items WHERE order_id=?",
          [o.id]
        );

        o.items = items;
      }

      res.json(orders);

    } catch (e) {

      console.error("VENDOR ORDERS ERROR:", e);

      res.status(500).json({
        message: "Could not load vendor orders",
        error: e.message
      });
    }
  });


  // =====================================
  // 3. UPDATE ORDER STATUS
  // =====================================

  app.patch("/api/orders/:id/status", auth, async (req, res) => {
    try {
      const shop = await getShop(db, req.vendor.id);

      if (!shop) {
        return res.status(404).json({
          message: "Shop not found"
        });
      }

      const { status } = req.body;

      if (!validStatuses.includes(status)) {
        return res.status(400).json({
          message: "Invalid order status"
        });
      }

      const [result] = await db.query(
        `UPDATE orders
         SET order_status=?
         WHERE id=? AND shop_id=?`,
        [
          status,
          req.params.id,
          shop.id
        ]
      );

      if (!result.affectedRows) {
        return res.status(404).json({
          message: "Order not found"
        });
      }

      res.json({
        message: "Order status updated successfully"
      });

    } catch (e) {

      console.error("UPDATE STATUS ERROR:", e);

      res.status(500).json({
        message: "Could not update order status"
      });
    }
  });


  // =====================================
  // 4. UPDATE PAYMENT STATUS
  // =====================================

  app.patch("/api/orders/:id/payment", auth, async (req, res) => {
    try {
      const shop = await getShop(db, req.vendor.id);

      if (!shop) {
        return res.status(404).json({
          message: "Shop not found"
        });
      }

      const { paymentStatus } = req.body;

      if (!["PENDING", "PAID", "CASH"].includes(paymentStatus)) {
        return res.status(400).json({
          message: "Invalid payment status"
        });
      }

      const [result] = await db.query(
        `UPDATE orders
         SET payment_status=?
         WHERE id=? AND shop_id=?`,
        [
          paymentStatus,
          req.params.id,
          shop.id
        ]
      );

      if (!result.affectedRows) {
        return res.status(404).json({
          message: "Order not found"
        });
      }

      res.json({
        message: "Payment status updated successfully"
      });

    } catch (e) {

      console.error("UPDATE PAYMENT ERROR:", e);

      res.status(500).json({
        message: "Could not update payment status"
      });
    }
  });


  // =====================================
  // 5. TRACK CUSTOMER ORDER
  // =====================================

  app.get("/api/orders/track/:id", async (req, res) => {
    try {
      const [rows] = await db.query(
        `SELECT
           o.*,
           o.customer_address AS delivery_address,
           o.total_amount AS total,
           o.order_status AS status,
           s.shop_name
         FROM orders o
         JOIN shops s ON s.id=o.shop_id
         WHERE o.id=?`,
        [req.params.id]
      );

      if (!rows.length) {
        return res.status(404).json({
          message: "Order not found"
        });
      }

      const [items] = await db.query(
        "SELECT * FROM order_items WHERE order_id=?",
        [req.params.id]
      );

      res.json({
        ...rows[0],
        items
      });

    } catch (e) {

      console.error("TRACK ORDER ERROR:", e);

      res.status(500).json({
        message: "Could not track order"
      });
    }
  });

};
