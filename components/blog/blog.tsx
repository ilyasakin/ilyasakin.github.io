import { dateFormat } from "../../utils/blog-date";
import styles from "./blog.module.scss";
import { articlePath } from "../../utils/seo";
import { IBlogPost } from "../../types/blog";
import { blogService } from "../../services/blog-service";

export const dynamic = "force-static";
export const revalidate = 86400; // Revalidate every 24 hours

export default async function Blog() {
  const allPosts: IBlogPost[] = (await blogService.getAllPosts()).sort(
    (a, b) => new Date(b.pubDate).getTime() - new Date(a.pubDate).getTime(),
  );

  return (
    <section className={styles.blog}>
      <div className={styles.heading}>
        <span className={styles.headingMarker} aria-hidden="true">
          /
        </span>
        <h2>Blog</h2>
        <span className={styles.headingCount} aria-hidden="true">
          {String(allPosts.length).padStart(2, "0")}
        </span>
      </div>
      {/* Native links work before hydration. Only warm articles on user intent. */}
      <script
        type="speculationrules"
        dangerouslySetInnerHTML={{
          __html: JSON.stringify({
            prerender: [
              { where: { href_matches: "/blog/*" }, eagerness: "moderate" },
            ],
          }),
        }}
      />
      <ol className={styles.posts}>
        {allPosts.map((post) => (
          <li key={post.source === "local" ? post.slug : post.link}>
            <a href={articlePath(post.slug)} className={styles.postLink}>
              <article className={styles.post}>
                <div className={styles.postBody}>
                  <div className={styles.meta}>
                    <time dateTime={new Date(post.pubDate).toISOString()}>
                      {dateFormat.format(new Date(post.pubDate))}
                    </time>
                    <span aria-hidden="true">·</span>
                    <span>
                      {post.source === "local" ? "Personal Blog" : "Medium"}
                    </span>
                  </div>
                  <h3>{post.title}</h3>
                  <p>{post.preview}</p>
                </div>
                <svg
                  className={styles.postArrow}
                  aria-hidden="true"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.6"
                >
                  <path d="M5 19 19 5M6 5h13v13" />
                </svg>
              </article>
            </a>
          </li>
        ))}
      </ol>
    </section>
  );
}
