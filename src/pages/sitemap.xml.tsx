import { GetServerSideProps } from 'next';
import { createClient } from '@supabase/supabase-js';
import { fetchAllRows } from '../utils/fetch-all-rows';

// bytebeat.cloud redirects to this address
const SITE_URL = 'https://www.bytebeat.cloud';

interface SitemapPost {
  id: string;
  created_at: string;
  updated_at: string | null;
}

function generateSiteMap(posts: SitemapPost[], tags: string[]) {
  return `<?xml version="1.0" encoding="UTF-8"?>
   <urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
     <!-- Static pages -->
     <url>
       <loc>${SITE_URL}</loc>
       <lastmod>${new Date().toISOString()}</lastmod>
       <changefreq>daily</changefreq>
       <priority>1.0</priority>
     </url>
     <url>
       <loc>${SITE_URL}/what-is-bytebeat</loc>
       <lastmod>${new Date().toISOString()}</lastmod>
       <changefreq>monthly</changefreq>
       <priority>0.7</priority>
     </url>
     <url>
       <loc>${SITE_URL}/explore</loc>
       <lastmod>${new Date().toISOString()}</lastmod>
       <changefreq>daily</changefreq>
       <priority>0.9</priority>
     </url>
     <url>
       <loc>${SITE_URL}/weekly-hall-of-fame</loc>
       <lastmod>${new Date().toISOString()}</lastmod>
       <changefreq>weekly</changefreq>
       <priority>0.8</priority>
     </url>
     <url>
       <loc>${SITE_URL}/about-weekly</loc>
       <lastmod>${new Date().toISOString()}</lastmod>
       <changefreq>monthly</changefreq>
       <priority>0.6</priority>
     </url>
     <url>
       <loc>${SITE_URL}/changelog</loc>
       <lastmod>${new Date().toISOString()}</lastmod>
       <changefreq>weekly</changefreq>
       <priority>0.5</priority>
     </url>
     <url>
       <loc>${SITE_URL}/privacy</loc>
       <lastmod>${new Date().toISOString()}</lastmod>
       <changefreq>monthly</changefreq>
       <priority>0.3</priority>
     </url>
     <url>
       <loc>${SITE_URL}/terms</loc>
       <lastmod>${new Date().toISOString()}</lastmod>
       <changefreq>monthly</changefreq>
       <priority>0.3</priority>
     </url>
     <url>
       <loc>${SITE_URL}/legal-notice</loc>
       <lastmod>${new Date().toISOString()}</lastmod>
       <changefreq>monthly</changefreq>
       <priority>0.3</priority>
     </url>
     <!-- Dynamic post pages -->
     ${posts
       .map((post) => {
         return `
     <url>
       <loc>${SITE_URL}/post/${post.id}</loc>
       <lastmod>${new Date(post.updated_at || post.created_at).toISOString()}</lastmod>
       <changefreq>weekly</changefreq>
       <priority>0.7</priority>
     </url>
   `;
       })
       .join('')}
     <!-- Tag pages -->
     ${tags
       .map((tag) => {
         return `
     <url>
       <loc>${SITE_URL}/tags/${encodeURIComponent(tag)}</loc>
       <changefreq>daily</changefreq>
       <priority>0.6</priority>
     </url>
   `;
       })
       .join('')}
   </urlset>
 `;
}

function SiteMap() {
  // getServerSideProps will do the heavy lifting
}

export const getServerSideProps: GetServerSideProps = async ({ res }) => {
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

  if (!supabaseUrl || !supabaseAnonKey) {
    res.statusCode = 500;
    res.end();
    return { props: {} };
  }

  const supabase = createClient(supabaseUrl, supabaseAnonKey);

  let posts: SitemapPost[];
  let tags: { name: string }[];

  try {
    [posts, tags] = await Promise.all([
      fetchAllRows<SitemapPost>((from, to) =>
        supabase
          .from('posts')
          .select('id, created_at, updated_at')
          .eq('is_draft', false)
          .order('created_at', { ascending: false })
          .order('id')
          .range(from, to),
      ),
      // Tags with at least one published post
      fetchAllRows<{ name: string }>((from, to) =>
        supabase
          .from('tags')
          .select('name, post_tags!inner(posts!inner(id))')
          .eq('post_tags.posts.is_draft', false)
          .limit(1, { referencedTable: 'post_tags' })
          .order('name')
          .range(from, to),
      ),
    ]);
  } catch (error) {
    // Search engines keep the previous sitemap and try again later. An incomplete one
    // would look as if the missing pages had been removed.
    console.error('Unable to build the sitemap', error);
    res.statusCode = 503;
    res.end();
    return { props: {} };
  }

  const sitemap = generateSiteMap(
    posts,
    tags.map((tag) => tag.name),
  );

  res.setHeader('Content-Type', 'text/xml');
  // Reading every post is slow: once a day is enough
  res.setHeader('Cache-Control', 'public, s-maxage=86400, stale-while-revalidate=86400');
  res.write(sitemap);
  res.end();

  return {
    props: {},
  };
};

export default SiteMap;
