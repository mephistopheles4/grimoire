// The pages' files read in the test's own process, for the tests that open pages and are not about how a file is read.
// The service reads them in a process of its own, with limits (page-files.ts), and page-files.test.mts holds that.

import { partsOf } from '../pages/page-parts.ts';
import type { loadBrigadeDeps } from './deps.ts';
import { openPageFiles, type PageFiles } from './page-files.ts';

/** What reads one kind of page: a skill's own `page.mjs`, or a stand-in for it. */
type Builder = { loadPageInput(input: any): any; validateContractAnswers?(input: any): any };
export type Loaders = { [kind in 'eagle-eye' | 'contract' | 'groundtrack' | 'page']?: () => Promise<any> };

/** Page files read by `loaders` in this process. A kind with none goes to the real worker. */
export function filesOf(loaders: Loaders, deps: Pick<Awaited<ReturnType<typeof loadBrigadeDeps>>, 'dir' | 'html'>): PageFiles {
  const real = openPageFiles({ depsDir: deps.dir });
  return {
    async load(skill, input) {
      const builder: Builder | undefined = await loaders[skill as keyof Loaders]?.();
      if (!builder) return real.load(skill, input);
      const loaded = await builder.loadPageInput(input);
      return loaded.ok ? { ...loaded, parts: partsOf(loaded.templateHtml, deps.html.parse), size: input.data === undefined ? 0 : Number((input.data as { size?: number }).size ?? 0) } : loaded;
    },
    checkAnswers: async input => (await loaders.contract!()).validateContractAnswers(input),
    close: () => real.close(),
  };
}
