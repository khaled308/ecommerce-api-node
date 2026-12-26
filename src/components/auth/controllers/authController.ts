import { Request, Response } from "express";
import jwt from "jsonwebtoken";
import authService from "../services/authService";
import mailer from "../../../shared/mail/defaultMailer";
import config from "../../../config";

class AuthController {
  async login(req: Request, res: Response) {
    try {
      const { email, password } = req.body;
      const user = await authService.loginService({ email, password });
      const token = jwt.sign(
        { userId: user.dataValues.id },
        config.jwtSecret as string
      );

      res.cookie("access_token", token, {
        maxAge: 1000 * 60 * 60 * 24 * 365,
      });

      const { password: _pw, ...safeUser } = user.dataValues;
      return res.status(200).json(safeUser);
    } catch (err) {
      const { message = "something went wrong" } = err as { message?: string };
      return res.status(400).json({ message });
    }
  }

  async register(req: Request, res: Response) {
    try {
      const { email, password, name } = req.body;
      const user = await authService.registerService({ email, password, name });
      const { password: _hashed, ...safeUser } = user.dataValues;
      return res.status(200).json(safeUser);
    } catch (err) {
      const { message = "something went wrong" } = err as { message?: string };
      return res.status(400).json({ message });
    }
  }

  async logout(req: Request, res: Response) {
    try {
      res.clearCookie("access_token");
      return res.status(200).json({ message: "success" });
    } catch (err) {
      const { message = "something went wrong" } = err as { message?: string };
      return res.status(400).json({ message });
    }
  }

  async createResetPasswordToken(req: Request, res: Response) {
    try {
      const { email } = req.body;
      const token = await authService.createResetPasswordTokenService({
        email,
      });
      void mailer
        .sendPasswordReset(email, {
          name: "there",
          resetUrl: `${config.websiteURL}/reset-password/${token.resetPasswordToken}`,
        })
        .catch((err) => console.log("reset email failed", err));

      return res.status(200).json(token);
    } catch (err) {
      const { message = "something went wrong" } = err as { message?: string };
      return res.status(400).json({ message });
    }
  }

  async resetPassword(req: Request, res: Response) {
    try {
      const { token, password } = req.body;
      const user = await authService.resetPasswordService({ token, password });
      const { password: _pw2, ...safeUser } = user.dataValues;
      return res.status(200).json(safeUser);
    } catch (err) {
      const { message = "something went wrong" } = err as { message?: string };
      return res.status(400).json({ message });
    }
  }
}

export default new AuthController();
