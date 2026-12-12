import { describePost } from "../../../data/article-descriptions";
import {
  articlePath,
  jsonLd,
  origin,
  pageMetadata,
  profile,
  socialImage,
} from "../../../utils/seo";
import { Metadata } from "next";
import BlogPost from "./blog-post";
import { notFound } from "next/navigation";
import { blogService } from "../../../services/blog-service";
import { cache } from "react";

const getPost = cache((slug: string) => blogService.getPost(slug));

export async function generateStaticParams() {
  const posts = await blogService.getAllPosts();
  return posts.map((post) => ({
    slug: post.slug,
  }));
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  const { slug } = await params;
  const post = await getPost(slug);
  if (!post) notFound();
  return pageMetadata(
    articlePath(post.slug),
    post.title,
    describePost(post),
    post,
  );
}

export default async function Page({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const post = await getPost(slug);

  if (!post) {
    notFound();
  }

  const url = origin + articlePath(post.slug);
  const article = {
    "@type": "BlogPosting",
    "@id": url + "#article",
    url,
    mainEntityOfPage: url,
    headline: post.title,
    description: describePost(post),
    image: new URL(post.thumbnail || socialImage, origin).href,
    datePublished: new Date(post.pubDate).toISOString(),
    author: profile,
    inLanguage: "en",
  };

  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: jsonLd(article) }}
      />
      <BlogPost post={post} />
    </>
  );
}
