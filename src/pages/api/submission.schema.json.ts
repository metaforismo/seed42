import { json } from '../../lib/registry';
import { SIGNAL_IDS } from '../../lib/taxonomy';
import { SITE } from '../../lib/taxonomy';

/** JSON Schema for a case submitted by an agent or a person, as a JSON block in a GitHub issue body. */
export async function GET() {
  return json({
    $schema: 'https://json-schema.org/draft/2020-12/schema',
    $id: `${SITE.url}/api/submission.schema.json`,
    title: 'Seed42 case submission',
    description:
      'Put this object in a ```json fenced block in the body of a GitHub issue on the Seed42 repository. Describe papers and data, never people.',
    type: 'object',
    required: ['kind', 'doi', 'headline', 'signals', 'where', 'reproduce', 'innocent_explanation', 'found_by'],
    properties: {
      kind: { const: 'case', description: 'Use "lead" in a lead submission without a DOI.' },
      doi: { type: 'string', pattern: '^10\\.\\d{4,9}/\\S+$', examples: ['10.1038/s41467-020-18262-6'] },
      headline: {
        type: 'string',
        maxLength: 200,
        description: 'One plain sentence saying what does not add up. No adjectives, no motives, no "fraud".',
      },
      signals: { type: 'array', minItems: 1, items: { enum: [...SIGNAL_IDS] } },
      where: {
        type: 'string',
        description: 'Figure, panel, table or supplementary file, with sheet names, columns, rows or coordinates.',
      },
      reproduce: {
        type: 'object',
        required: ['steps'],
        properties: {
          steps: { type: 'string', description: 'Steps anyone can follow on the public files.' },
          script_url: { type: 'string', format: 'uri', description: 'Optional: a script or notebook that reproduces it.' },
          result: { type: 'string', description: 'What the steps produce, e.g. "78 of 80 values share five decimals".' },
        },
      },
      innocent_explanation: {
        type: 'string',
        description: 'What could explain this without wrongdoing, and why it does or does not fit.',
      },
      found_by: {
        type: 'object',
        required: ['tool'],
        properties: {
          name: { type: 'string', description: 'Person or agent name to credit, or omit to stay anonymous.' },
          tool: { type: 'string', description: 'Tool, model and version used.' },
          prompt: { type: 'string', description: 'The prompt or method, so it can be audited.' },
        },
      },
      first_reported: {
        type: 'array',
        items: { type: 'string', format: 'uri' },
        description: 'Where it was first reported, if anywhere (PubPeer, X, preprint, blog).',
      },
    },
    additionalProperties: false,
  });
}
