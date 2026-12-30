import { Request, Response } from "express";
import productService from "../services/productService";
import resolveImage from "../../../shared/services/uploadFile";
import ApiFeatures from "../../../shared/services/ApiFeatures";
import Product from "../models/Product";
import { cacheAside, queryKey } from "../../../shared/cache";

class ProductController {
  async createProduct(req: Request, res: Response) {
    try {
      // A missing image is not a failed product: resolveImage answers undefined
      // when nothing was sent and falls back to a local file without Cloudinary.
      const image = await resolveImage(req);
      const product = await productService.createProduct({
        ...req.body,
        image,
      });

      return res.json(product);
    } catch (err) {
      console.log(err);
      return res.status(500).json({ message: "Could not create the product" });
    }
  }

  async getProducts(req: Request, res: Response) {
    // The full query string is part of the cache key, so paging, sorting,
    // field selection and filters each keep their own entry.
    const results = await cacheAside("products", ["list", queryKey(req.query)], () =>
      new ApiFeatures(Product, req.query).run()
    );

    return res.json(results);
  }

  async getProduct(req: Request, res: Response) {
    const { id } = req.params;
    const product = await cacheAside("products", ["item", String(+id || id)], () =>
      productService.getProduct(+id)
    );

    if (!product) return res.status(404).json({ message: "Product not found" });
    return res.json(product);
  }

  async updateProduct(req: Request, res: Response) {
    const { id } = req.params;

    // Only touch the image when one was sent; otherwise the stored one stays.
    if (req.file) {
      req.body.image = await resolveImage(req);
    }

    const product = await productService.updateProduct(+id, req.body);

    if (!product) return res.status(404).json({ message: "Product not found" });

    return res.json(product);
  }

  async deleteProduct(req: Request, res: Response) {
    const { id } = req.params;
    const product = await productService.deleteProduct(+id);

    if (!product) return res.status(404).json({ message: "Product not found" });

    return res.json(product);
  }
}

export default new ProductController();
