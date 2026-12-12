import Link from "next/link";
import styles from "../../app/blog/[slug]/blog-post.module.scss";

export default function BackButton() {
  return (
    <Link href="/" className={styles.backLink}>
      <span aria-hidden="true">←</span> Back to home
    </Link>
  );
}
