import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  serverExternalPackages: ["nodemailer", "croner", "imapflow", "mailparser"],
};

export default nextConfig;
