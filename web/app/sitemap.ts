import type { MetadataRoute } from "next";

export default function sitemap(): MetadataRoute.Sitemap {
  return [{ url: "https://www.agmail.app/", changeFrequency: "monthly", priority: 1 }];
}
