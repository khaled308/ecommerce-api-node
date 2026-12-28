import ProductInterface from "../interfaces/ProductInterface";
import Product from "../models/Product";
import { invalidate } from "../../../shared/cache";

class ProductService {
  async createProduct(data: Omit<ProductInterface, "id">) {
    try {
      const product = await Product.create(data);
      await invalidate("products");

      return product;
    } catch (error) {
      console.log(error);
    }
  }

  async getProducts() {
    try {
      const products = await Product.findAll();

      return products;
    } catch (error) {
      console.log(error);
    }
  }

  async getProduct(id: number) {
    try {
      const product = await Product.findByPk(id);

      return product;
    } catch (error) {
      console.log(error);
    }
  }

  async updateProduct(id: number, data: Omit<ProductInterface, "id">) {
    try {
      const [affected] = await Product.update(data, {
        where: { id },
      });
      const product = await Product.findByPk(id);
      if (affected > 0) await invalidate("products");
      return product;
    } catch (error) {
      console.log(error);
    }
  }

  async deleteProduct(id: number) {
    try {
      const product = await Product.destroy({
        where: { id },
      });
      if (product > 0) await invalidate("products");
      return product;
    } catch (error) {
      console.log(error);
    }
  }

  async getProductsCount() {
    try {
      const productsCount = await Product.count();
      return productsCount;
    } catch (error) {
      console.log(error);
    }
  }

  async getProductsByCategoryId(categoryId: number) {
    try {
      const products = await Product.findAll({
        where: {
          categoryId,
        },
      });
      return products;
    } catch (error) {
      console.log(error);
    }
  }
}

export default new ProductService();
