/** The tools, in tab order; the first is the default route. The one place that lists every block. */
import { initial } from '../blocks/initial.ts';
import { plait } from '../blocks/plait.ts';
import { ruling } from '../blocks/ruling.ts';
import { placeable, type Placeable } from './block-form.ts';
import { folioTool } from './folio-page.ts';
import { initialForm } from './initial-form.ts';
import { plaitForm } from './plait-form.ts';
import { tool, type Tool } from './router.ts';
import { rulingForm } from './ruling-form.ts';

/** Every block with its form: each gets its own tab, and the folio can place any of them. */
const BLOCKS: readonly Placeable[] = [placeable(plait, plaitForm), placeable(ruling, rulingForm), placeable(initial, initialForm)];

/** The single-block tools (also the seeds of the shared page settings). */
export const TOOLS: readonly Tool[] = BLOCKS.map((b) => tool(b.block, b.form));

/** Every tab: the tools, then the folio. */
export const TABS: readonly Tool[] = [...TOOLS, folioTool(BLOCKS)];
