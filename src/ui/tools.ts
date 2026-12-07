/** The tools, in tab order; the first is the default route. The one place that lists every block. */
import { plait } from '../blocks/plait.ts';
import { ruling } from '../blocks/ruling.ts';
import { plaitForm } from './plait-form.ts';
import { rulingForm } from './ruling-form.ts';
import { tool, type Tool } from './router.ts';

export const TOOLS: readonly Tool[] = [tool(plait, plaitForm), tool(ruling, rulingForm)];
