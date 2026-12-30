import express from "express";
import cookieParser from "cookie-parser";
import cors from "cors";
import path from "path";
import categoryRoutes from "./components/category/routes/categoryRoutes";
import productRoutes from "./components/product/routes/productRoutes";
import authRoutes from "./components/auth/routes/authRoutes";
import reviewRoutes from "./components/review/routes/reviewRoutes";
import wishlistRoutes from "./components/wishlist/routes/wishlistRoutes";
import couponRoutes from "./components/coupon/routes/couponRoutes";
import cartRoutes from "./components/cart/routes/cartRoutes";
import adminRoutes from "./components/admin/routes/adminRoutes";
import orderRoutes from "./components/order/routes/orderRoutes";
import paymentRoutes from "./components/payment/routes/paymentRoutes";

const app = express();

app.use(express.json());
app.use(express.urlencoded({ extended: true }));
app.use(cookieParser());
app.use(cors());

// Product images uploaded without Cloudinary credentials are kept on this
// machine and served from here, so the URL stored on the product still resolves.
app.use("/uploads", express.static(path.join(__dirname, "..", "public", "uploads")));

app.get("/api/health", (req, res) => {
  return res.json({ status: "ok" });
});

app.use("/api/categories", categoryRoutes);
app.use("/api/products", productRoutes);
app.use("/api/auth", authRoutes);
app.use("/api/reviews", reviewRoutes);
app.use("/api/wishlist", wishlistRoutes);
app.use("/api/coupons", couponRoutes);
app.use("/api/cart", cartRoutes);
app.use("/api/admin", adminRoutes);
app.use("/api/orders", orderRoutes);
app.use("/api/payments", paymentRoutes);

export const handelAppError = () => {
  // catch 404 and forward to error handler
  app.use(function (req: any, res: any, next: any) {
    res.status(404).json({ message: "Not Found" });
  });

  // error handler
  app.use(function (err: any, req: any, res: any, next: any) {
    console.error(err.stack);

    if (err && err.name === "MulterError") {
      const message =
        err.code === "LIMIT_FILE_SIZE"
          ? "Image must be 4 MB or smaller"
          : "Only JPEG, PNG or WebP images are accepted";

      return res.status(400).json({ message });
    }

    res.status(500).json({ message: "Something broke!" });
  });
};

export default app;
