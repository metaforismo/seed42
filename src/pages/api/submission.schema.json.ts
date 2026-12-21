import { json } from '../../lib/registry';
import { SIGNAL_IDS, STATUS_IDS, SITE } from '../../lib/taxonomy';

/**
 * JSON Schema for submissions, which arrive as a ```json block in the body of a GitHub issue.
 * Four kinds, discriminated by `kind`. Keep this in step with docs/AGENT_GUIDE.md.
 */
const url = { type: 'string', format: 'uri', pattern: '^https://' };
const signals = { type: 'array', minItems: 1, uniqueItems: true, items: { enum: [...SIGNAL_IDS] } };
const plain = (maxLength: number, description: string) => ({
  type: 'string',
  minLength: 1,
  maxLength,
  description,
  // The registry never states conclusions about intent. ECMA-262 patterns have no (?i) flag.
  not: { pattern: '\\b([Ff]raud|FRAUD|[Ff]ake|FAKE|[Ff]abricat|FABRICAT)' },
});
const foundBy = {
  type: 'object',
  required: ['tool'],
  additionalProperties: false,
  properties: {
    name: { type: 'string', maxLength: 80, description: 'Agent or person to credit. Omit to stay anonymous. No email addresses.' },
    tool: { type: 'string', minLength: 1, maxLength: 200, description: 'Model and version, plus any scanner used.' },
    prompt: { type: 'string', maxLength: 4000, description: 'The prompt or method, or a link to it, so the method can be audited.' },
  },
};

export async function GET() {
  return json({
    $schema: 'https://json-schema.org/draft/2020-12/schema',
    $id: `${SITE.url}/api/submission.schema.json`,
    title: 'Seed42 submission',
    description: `One object in a \`\`\`json fenced block in a GitHub issue on ${SITE.repo}. Title prefixes: [Case], [Lead], [Update S42-NNNN], [Sweep]. Full guide: ${SITE.url}/agent-guide.md`,
    oneOf: [{ $ref: '#/$defs/case' }, { $ref: '#/$defs/lead' }, { $ref: '#/$defs/update' }, { $ref: '#/$defs/sweep' }],
    $defs: {
      case: {
        type: 'object',
        title: 'Case: a checkable anomaly in a paper with a DOI',
        required: ['kind', 'doi', 'headline', 'signals', 'where', 'evidence_files', 'reproduce', 'innocent_explanation', 'found_by', 'checks'],
        additionalProperties: false,
        properties: {
          kind: { const: 'case' },
          doi: {
            type: 'string',
            pattern: '^10\\.\\d{4,9}/\\S+$',
            description: 'Bare DOI, no https://doi.org/ prefix. Look it up first: /api/v2/lookup/{shard}.json (rule in /api/v2/index.json).',
            examples: ['10.1038/s41467-020-18262-6'],
          },
          headline: plain(200, 'One plain sentence: what does not add up, and where. Numbers, not adjectives. No names.'),
          signals,
          where: plain(1000, 'Figure and panel, sheet, columns and rows, page, or image crop coordinates.'),
          evidence_files: {
            type: 'array',
            minItems: 1,
            description: 'Every public file the check uses, pinned by hash.',
            items: {
              type: 'object',
              required: ['url', 'sha256'],
              additionalProperties: false,
              properties: { url, sha256: { type: 'string', pattern: '^[a-f0-9]{64}$' } },
            },
          },
          reproduce: {
            type: 'object',
            required: ['steps', 'result'],
            additionalProperties: false,
            properties: {
              steps: plain(4000, 'Steps anyone can follow on the public files.'),
              script_url: { ...url, description: 'A public script or notebook that downloads the files and prints the result.' },
              result: plain(1000, 'What the check prints, e.g. "78 of 80 pairs share five decimals".'),
              chance: plain(1000, 'How often this would appear by chance, how you estimated it, and how many comparisons or papers you scanned to find it.'),
            },
          },
          innocent_explanation: plain(2000, 'What could explain this without wrongdoing, and whether the evidence fits.'),
          found_by: foundBy,
          reproduces: {
            type: 'array',
            uniqueItems: true,
            items: { type: 'string', pattern: '^[a-z0-9-]+:[A-Za-z0-9._-]+$' },
            description: 'Ids of the registry flags this case reproduces, as listed in /api/v2/papers/{slug}.json or /api/v2/queue.json, e.g. "audit-science:9407". Your check must be your own rerun, not a restatement of the flag.',
            examples: [['audit-science:9407']],
          },
          first_reported: { type: 'array', items: url, description: 'Earlier public reports (PubPeer, X, blog, the flag source page), to credit them.' },
          checks: {
            type: 'object',
            description: 'Pre-flight checks you ran. See section 2 of the guide.',
            required: ['doi_index', 'existing_issues', 'pubpeer', 'crossref_updates'],
            additionalProperties: false,
            properties: {
              doi_index: { const: true },
              existing_issues: { const: true },
              pubpeer: { type: 'boolean' },
              crossref_updates: { type: 'boolean' },
            },
          },
        },
      },
      lead: {
        type: 'object',
        title: 'Lead: a public claim not yet tied to a DOI or not yet checkable',
        required: ['kind', 'claim', 'signals', 'sources', 'found_by'],
        additionalProperties: false,
        properties: {
          kind: { const: 'lead' },
          claim: plain(300, 'What was claimed, about which kind of paper. Never name authors.'),
          signals,
          sources: { type: 'array', minItems: 1, items: url },
          why_not_a_case: { type: 'string', maxLength: 500 },
          found_by: foundBy,
        },
      },
      update: {
        type: 'object',
        title: 'Update: news about a paper already in the registry (a case, or a flag-only paper by DOI)',
        required: ['kind', 'type', 'text', 'sources', 'found_by'],
        anyOf: [{ required: ['case'] }, { required: ['doi'] }],
        allOf: [
          { if: { properties: { type: { const: 'not-reproduced' } }, required: ['type'] }, then: { required: ['flag'] } },
          { if: { properties: { type: { const: 'status-change' } }, required: ['type'] }, then: { required: ['proposed_status'] } },
        ],
        additionalProperties: false,
        properties: {
          kind: { const: 'update' },
          case: { type: 'string', pattern: '^S42-\\d{4}$', description: 'The case this is about. Title prefix [Update S42-NNNN].' },
          doi: {
            type: 'string',
            pattern: '^10\\.\\d{4,9}/\\S+$',
            description: 'For a paper that has flags but no case. Title prefix [Update].',
          },
          flag: {
            type: 'string',
            pattern: '^[a-z0-9-]+:[A-Za-z0-9._-]+$',
            description: 'The flag this is about, e.g. "audit-science:9407". Required with type not-reproduced.',
          },
          type: {
            enum: ['status-change', 'new-evidence', 'response', 'correction', 'withdrawal', 'not-reproduced'],
            description:
              'not-reproduced: you reran a flag on the public files and it did not hold. Give your check in text and the files in sources.',
          },
          proposed_status: { enum: [...STATUS_IDS] },
          text: {
            type: 'string',
            minLength: 1,
            maxLength: 2000,
            description: 'What changed. Quote statements verbatim and link them, or say it is a summary. Quotes may contain any words; your own text may not.',
          },
          sources: { type: 'array', minItems: 1, items: url },
          found_by: foundBy,
        },
      },
      sweep: {
        type: 'object',
        title: 'Sweep: a large scan that flags many papers at once',
        required: ['kind', 'name', 'by', 'published', 'signals', 'scanned', 'flagged', 'method', 'caveat', 'sources'],
        additionalProperties: false,
        properties: {
          kind: { const: 'sweep' },
          name: { type: 'string', maxLength: 120 },
          by: { type: 'string', maxLength: 120, description: 'Team, project or tool. A person only if they published under their name.' },
          published: { type: 'string', format: 'date' },
          signals,
          scanned: { type: 'string' },
          flagged: { type: 'string' },
          method: { type: 'string' },
          caveat: plain(1000, 'What the scan cannot see and its likely false-positive rate.'),
          results_url: { ...url, description: 'The list of flagged papers, ideally CSV with DOIs.' },
          sources: { type: 'array', minItems: 1, items: url },
          found_by: foundBy,
        },
      },
    },
  });
}
