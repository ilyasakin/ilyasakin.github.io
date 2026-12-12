import { Suspense } from "react";
import { unstable_cache } from "next/cache";
import styles from "./blog-post.module.scss";
import { dateFormat } from "../../../utils/blog-date";
import ReactMarkdown from "react-markdown";
import BackButton from "../../../components/back-button/back-button";
import parse, {
  HTMLReactParserOptions,
  DOMNode,
  Element,
} from "html-react-parser";
import Image from "next/image";
import { sanitize } from "isomorphic-dompurify";
import { getPlaiceholder } from "plaiceholder";
import { IBlogPost as BlogPostType } from "../../../types/blog";

interface Props {
  post: BlogPostType;
}

type ImageMeta = { base64: string; width: number; height: number };

async function getImageMeta(src: string): Promise<ImageMeta | null> {
  try {
    const res = await fetch(src);
    if (!res.ok) return null;
    const buffer = Buffer.from(await res.arrayBuffer());
    const {
      base64,
      metadata: { width, height },
    } = await getPlaiceholder(buffer, { size: 10 });
    return { base64, width, height };
  } catch {
    return null;
  }
}

const cachedImageMeta = unstable_cache(getImageMeta, ["article-image-v1"], {
  revalidate: 86400,
});

interface ArticleImageProps {
  src: string;
  alt: string;
  width?: string;
  height?: string;
  className?: string;
  eager: boolean;
}

async function ArticleImage({
  src,
  alt,
  width,
  height,
  className,
  eager,
}: ArticleImageProps) {
  const meta = await cachedImageMeta(src);
  return (
    <Image
      src={src}
      alt={alt}
      width={meta?.width ?? (Number(width) || 1024)}
      height={meta?.height ?? (Number(height) || 576)}
      className={className}
      loading={eager ? "eager" : "lazy"}
      placeholder={meta?.base64 ? "blur" : "empty"}
      blurDataURL={meta?.base64}
      sizes="(max-width: 768px) 90vw, 688px"
    />
  );
}

export default function BlogPost({ post }: Props) {
  const isLocalPost = post.source === "local";
  const firstImage = post.content.match(/<img[^>]+src=["']([^"']+)["']/i)?.[1];

  // Stream text immediately, even when a remote image is slow.
  const renderImage = (
    src: string,
    alt: string,
    width?: string,
    height?: string,
    className?: string,
  ) => (
    <Suspense
      fallback={<span aria-hidden="true" className={styles.imagePlaceholder} />}
    >
      <ArticleImage
        src={src}
        alt={alt}
        width={width}
        height={height}
        className={className}
        eager={src === firstImage}
      />
    </Suspense>
  );

  // NOTE: `instanceof Element` is unreliable here — html-react-parser re-exports
  // the class from `domhandler`, and ESM/CJS class duplication can break identity.
  // Duck-typing on `.type === 'tag'` is the recommended workaround.
  const isImg = (node: DOMNode): node is Element =>
    (node as Element).type === "tag" && (node as Element).name === "img";

  const parserOptions: HTMLReactParserOptions = {
    replace: (domNode) => {
      if (isImg(domNode)) {
        const { src, alt = "", width, height } = domNode.attribs;
        if (!src) return undefined;
        return renderImage(src, alt, width, height, domNode.attribs.class);
      }
      return undefined;
    },
  };

  const sanitizedContent = sanitize(post.content, {
    ALLOWED_TAGS: [
      "p",
      "br",
      "hr",
      "b",
      "i",
      "em",
      "strong",
      "a",
      "img",
      "h1",
      "h2",
      "h3",
      "h4",
      "h5",
      "h6",
      "ul",
      "ol",
      "li",
      "blockquote",
      "code",
      "pre",
      "figure",
      "figcaption",
    ],
    ALLOWED_ATTR: ["href", "src", "alt", "title", "width", "height", "class"],
  });

  return (
    <div className={styles.container}>
      <nav className={styles.nav} aria-label="Navigation">
        <BackButton />
      </nav>

      <article className={styles.article}>
        <header>
          <div className={styles.meta}>
            <time dateTime={new Date(post.pubDate).toISOString()}>
              {dateFormat.format(new Date(post.pubDate))}
            </time>
            {!isLocalPost && <span aria-hidden="true">·</span>}
            {post.source === "medium" && (
              <a
                href={post.link}
                target="_blank"
                rel="noopener noreferrer"
                className={styles.mediumLink}
              >
                Read on Medium ↗
              </a>
            )}
          </div>
          <h1>{post.title}</h1>
        </header>

        {isLocalPost ? (
          <div className={styles.content}>
            <ReactMarkdown
              components={{
                img: ({ src, alt }) => {
                  if (!src || typeof src !== "string") return null;
                  return renderImage(src, alt || "");
                },
              }}
            >
              {post.content}
            </ReactMarkdown>
          </div>
        ) : (
          <div className={styles.content}>
            {parse(sanitizedContent, parserOptions)}
          </div>
        )}
      </article>
    </div>
  );
}
