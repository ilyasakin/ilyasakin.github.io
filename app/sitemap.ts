import type { MetadataRoute } from "next";
import { blogService } from "../services/blog-service";
import { articlePath, origin } from "../utils/seo";

export const revalidate = 86400;

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const posts = await blogService.getAllPosts();
  return ["/", ...posts.map((post) => articlePath(post.slug))].map((path) => ({
    url: origin + path,
  }));
}
