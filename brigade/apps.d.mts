// The types of apps.mjs, for the TypeScript that imports it.

export type PageAbilities = {
  /** It gets a page only when its client said that it draws pages. */
  readonly mustSayItDraws: boolean
  /** Its chat takes a page's line only under the code that the owner vouched for. */
  readonly needsCode: boolean
  /** It asks the owner before a call of a tool that does not say whether it only reads. */
  readonly needsHints: boolean
  /** Its page can ask to stand beside the chat. */
  readonly docks: boolean
}
/** What an app does with a page it draws in a chat. */
export type ViewAbilities = {
  /** Its page can ask to stand beside the chat. */
  readonly docks: boolean
  /** Its page puts what it is given into the chat. Without it, the app's mod does. */
  readonly delivers: boolean
  /** It draws the page between the chat's messages, and may look at each of its calls first. */
  readonly inChat?: boolean
}
type InChat = { readonly name: string; readonly view: ViewAbilities }
type WithPage = { readonly name: string } & { readonly page: PageAbilities }

export const APPS: { readonly 'claude-code': InChat; readonly antigravity: WithPage; readonly codex: WithPage }
export type App = keyof typeof APPS
/** An app whose page delivers into the chat. */
export type PageApp = { [app in App]: (typeof APPS)[app] extends WithPage ? app : never }[App]
export function pageOf(app: PageApp): PageAbilities
/** It says nothing of one connection: whether that one gets a page is `drawsPage` in service/hosts.ts, and which app's its caller may have, `panelAppOf` in service/leads.ts. */
export function pageOf(app: unknown): PageAbilities | undefined
export function viewOf(app: App): ViewAbilities
export function viewOf(app: unknown): ViewAbilities | undefined
export function nameOf(app: unknown): string | undefined
