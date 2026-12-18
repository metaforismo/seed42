import raw from '../../docs/AGENT_GUIDE.md?raw';

/** The agent guide as raw Markdown, for loading straight into a model's context. */
export async function GET() {
  const md = raw.replace(/^---[\s\S]*?---\n+/, '');
  return new Response(`# Submitting to Seed42, a guide for agents\n\n${md}`, {
    headers: { 'Content-Type': 'text/markdown; charset=utf-8', 'Access-Control-Allow-Origin': '*' },
  });
}
