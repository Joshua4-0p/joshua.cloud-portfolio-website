import '../../app/blog/article.css';

export default function ArticleBody({ html }: { html: string }) {
  return <div className="article" dangerouslySetInnerHTML={{ __html: html }} />;
}
