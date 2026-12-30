import Product from "../../product/models/Product";
import Cart from "../models/Cart";
import CartItem from "../models/CartItem";

class CartService {
  public async getCart(userId: number) {
    try {
      const cart = await Cart.findOne({
        where: { userId },
        include: [
          {
            model: CartItem,
            as: "cartItems",
            include: [
              {
                model: Product,
                as: "product",
              },
            ],
          },
        ],
      });

      return cart;
    } catch (err) {
      throw err;
    }
  }

  public async addToCart(userId: number, productId: number) {
    try {
      let cart = await Cart.findOne({
        where: { userId },
      });

      if (!cart) {
        await Cart.create({ userId });
        // The instance that comes back from create has no id: the model declares
        // class fields that shadow Sequelize's getters. Reading the row again is
        // what makes the cart usable on its very first item.
        cart = await Cart.findOne({ where: { userId } });
      }

      if (!cart) {
        throw new Error("Could not create the cart");
      }

      const cartId = Number(cart.get("id"));

      const cartItem = await CartItem.findOne({
        where: { cartId, productId },
      });

      if (cartItem) {
        // Through get()/update(): the model's class fields shadow Sequelize's
        // getters, so `cartItem.quantity += 1` would write NaN into the object
        // and leave the stored quantity untouched.
        await cartItem.update({
          quantity: Number(cartItem.get("quantity")) + 1,
        });
      } else {
        await CartItem.create({
          cartId,
          productId,
          quantity: 1,
        });
      }
    } catch (err) {
      throw err;
    }
  }

  public async updateCart(userId: number, productId: number, quantity: number) {
    try {
      const cart = await Cart.findOne({
        where: { userId },
      });

      if (!cart) {
        return;
      }

      CartItem.update(
        { quantity },
        {
          where: { cartId: cart.dataValues.id, productId },
        }
      );

      return await this.getCart(userId);
    } catch (err) {
      throw err;
    }
  }

  public async removeItem(userId: number, productId: number) {
    try {
      const cart = await Cart.findOne({
        where: { userId },
      });

      if (!cart) {
        return;
      }

      const cartItem = await CartItem.findOne({
        where: { cartId: cart.dataValues.id, productId },
      });

      if (!cartItem) {
        return;
      }

      await cartItem.destroy();

      return await this.getCart(userId);
    } catch (err) {
      throw err;
    }
  }

  public async clearCart(userId: number) {
    try {
      const cart = await Cart.findOne({
        where: { userId },
      });

      if (!cart) {
        return;
      }

      await CartItem.destroy({
        where: { cartId: cart.dataValues.id },
      });

      return await this.getCart(userId);
    } catch (err) {
      throw err;
    }
  }
}

export default new CartService();
