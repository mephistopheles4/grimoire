// Which account and provider a Claude Code member would work under. `claude` takes
// them from its environment first, and a member gets the service's, which is that of
// whichever session started the service. So a shim tells the service its own session's,
// as one keyed digest, and the service refuses a start when the two differ. No value
// leaves the process it is in.
//
// The names are from Claude Code's pages on environment variables and authentication.
// Left out on purpose: CLAUDE_CODE_OAUTH_TOKEN, which Claude Code gives no MCP server
// and a host may renew for each session, and the account ids Claude Desktop sets, which
// a terminal session lacks.

import { createHmac } from 'node:crypto'

const ALWAYS = [
  'ANTHROPIC_API_KEY', 'ANTHROPIC_AUTH_TOKEN', 'ANTHROPIC_CUSTOM_HEADERS', 'ANTHROPIC_PROFILE', 'ANTHROPIC_CONFIG_DIR',
  'ANTHROPIC_FEDERATION_RULE_ID', 'ANTHROPIC_ORGANIZATION_ID', 'ANTHROPIC_WORKSPACE_ID',
]

const AWS = ['AWS_PROFILE', 'AWS_CONFIG_FILE', 'AWS_SHARED_CREDENTIALS_FILE', 'AWS_ACCESS_KEY_ID', 'AWS_BEARER_TOKEN_BEDROCK']

/** Each provider's switch, and what chooses the account or the address there. Those count only while the switch is on: many shells set AWS_PROFILE for other work. */
const PROVIDERS: { readonly [name: string]: readonly string[] } = {
  CLAUDE_CODE_USE_BEDROCK: [...AWS, 'ANTHROPIC_BEDROCK_BASE_URL'],
  CLAUDE_CODE_USE_MANTLE: [...AWS, 'ANTHROPIC_BEDROCK_MANTLE_BASE_URL'],
  CLAUDE_CODE_USE_ANTHROPIC_AWS: [...AWS, 'ANTHROPIC_AWS_API_KEY', 'ANTHROPIC_AWS_BASE_URL', 'ANTHROPIC_AWS_WORKSPACE_ID'],
  CLAUDE_CODE_USE_VERTEX: ['ANTHROPIC_VERTEX_PROJECT_ID', 'GOOGLE_CLOUD_PROJECT', 'GCLOUD_PROJECT', 'ANTHROPIC_VERTEX_BASE_URL', 'GOOGLE_APPLICATION_CREDENTIALS'],
  CLAUDE_CODE_USE_ANTHROPIC_GOOGLE_CLOUD: [
    'ANTHROPIC_GOOGLE_CLOUD_PROJECT', 'ANTHROPIC_GOOGLE_CLOUD_WORKSPACE_ID', 'ANTHROPIC_GOOGLE_CLOUD_BASE_URL', 'GOOGLE_APPLICATION_CREDENTIALS',
  ],
  CLAUDE_CODE_USE_FOUNDRY: ['ANTHROPIC_FOUNDRY_API_KEY', 'ANTHROPIC_FOUNDRY_AUTH_TOKEN', 'ANTHROPIC_FOUNDRY_BASE_URL', 'ANTHROPIC_FOUNDRY_RESOURCE'],
}

const DEFAULT_ADDRESS = 'https://api.anthropic.com'

/** The digest of the account and provider an environment chooses. Only one made with the same key compares. */
export function accountDigest(key: string, env: { readonly [name: string]: string | undefined }): string {
  const on = Object.keys(PROVIDERS).filter(name => /^(1|true|yes|on)$/i.test(env[name] ?? ''))
  // Claude Desktop sets the default address, and a terminal sets none.
  const address = (env.ANTHROPIC_BASE_URL ?? '').replace(/\/+$/, '')
  const chosen = [...ALWAYS, ...on.flatMap(name => PROVIDERS[name])].map(name => [name, env[name] ?? ''])
  return createHmac('sha256', key)
    .update(JSON.stringify([on, address === DEFAULT_ADDRESS ? '' : address, chosen]))
    .digest('hex')
}
