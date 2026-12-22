import type { MetadataRoute } from "next";

export default function robots(): MetadataRoute.Robots {
  return {
    rules: [
      {
        userAgent: ["meta-externalagent", "meta-webindexer", "GPTBot", "CCBot"],
        disallow: "/",
      },
      { userAgent: "*", allow: "/" },
    ],
  };
}
