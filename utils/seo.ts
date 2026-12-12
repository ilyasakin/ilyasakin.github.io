import type { Metadata } from "next";
import type { IBlogPost } from "../types/blog";

export const origin = "https://ilyasakin.dev";
export const author = "İlyas Akın";
export const profile = {
  "@type": "Person",
  "@id": origin + "/#author",
  name: author,
  url: origin + "/",
  jobTitle: "Software Architect",
  worksFor: { "@type": "Organization", name: "Kuika Software" },
  sameAs: [
    "https://github.com/ilyasakin",
    "https://ilyasakin.medium.com",
    "https://www.linkedin.com/in/ilyasakin",
  ],
};

export const articlePath = (slug: string) =>
  "/blog/" + encodeURIComponent(slug);
export const socialImage = origin + "/share.png";

export function pageMetadata(
  path: string,
  title: string,
  description: string,
  post?: IBlogPost,
): Metadata {
  const url = new URL(path, origin).href;
  const image = post?.thumbnail
    ? new URL(post.thumbnail, origin).href
    : socialImage;
  const images = [
    {
      url: image,
      alt: image === socialImage ? "İlyas Akın, Software Architect" : title,
    },
  ];
  const socialTitle = path === "/" ? title : title + " | " + author;
  return {
    title: { absolute: socialTitle },
    description,
    alternates: { canonical: url },
    openGraph: {
      title: socialTitle,
      description,
      url,
      siteName: author,
      locale: "en_US",
      images,
      ...(post
        ? {
            type: "article",
            publishedTime: new Date(post.pubDate).toISOString(),
            authors: [profile.url],
          }
        : { type: "website" }),
    },
    twitter: {
      card: "summary_large_image",
      title: socialTitle,
      description,
      images,
    },
  };
}

export function jsonLd(data: object) {
  return JSON.stringify({ "@context": "https://schema.org", ...data }).replace(
    /</g,
    "\\u003c",
  );
}
