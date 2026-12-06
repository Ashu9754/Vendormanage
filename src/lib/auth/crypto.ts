import { createHash, randomBytes } from "node:crypto";
import bcrypt from "bcryptjs";

export const newToken = () => randomBytes(32).toString("base64url");
export const hashToken = (token: string) => createHash("sha256").update(token).digest("hex");

export const hashPassword = (password: string) => bcrypt.hash(password, 12);
export const verifyPassword = (password: string, hash: string) => bcrypt.compare(password, hash);

/** A random password hash nobody knows: used for accounts that must set a password via a setup link. */
export const unusablePasswordHash = () => hashPassword(randomBytes(32).toString("hex"));

let dummy: string | undefined;
/** A valid bcrypt hash used to keep login timing constant when the email is unknown. */
export const dummyHash = () => (dummy ??= bcrypt.hashSync("timing-equaliser", 12));
