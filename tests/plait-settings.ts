/**
 * The plait tool's whole saved record (page settings + plait params) as one
 * object, the shape the golden fixtures and the sizing tests were written
 * against before blocks. Each helper is a thin join over the production code
 * (the generic record/output modules + the plait block), so the existing
 * assertions run unchanged against the new structure.
 */
import { plait, plaitLabel } from '../src/blocks/plait.ts';
import type { Box } from '../src/core/block.ts';
import { footerCaption } from '../src/core/decorations.ts';
import { printableBox, PAGE_DEFAULTS, type PageSettings } from '../src/core/page.ts';
import type { PlaitBlockParams } from '../src/core/plait-params.ts';
import type { PlaitParams } from '../src/core/plait.ts';
import * as sizing from '../src/core/sizing.ts';
import { joinRecord, parseRecord, serializeRecord, storageKey } from '../src/core/record.ts';
import type { Unit } from '../src/core/units.ts';
import { blockLayout, blockPdf, blockSvg, type PdfDocOptions } from '../src/render/block-output.ts';
import type { PdfSink } from '../src/render/pdf.ts';

export type Settings = PageSettings & PlaitBlockParams;

export const STORAGE_KEY = storageKey(plait);

export const DEFAULTS: Readonly<Settings> = joinRecord(plait, { page: PAGE_DEFAULTS, params: plait.defaults() }) as unknown as Settings;

export const parseSettings = (raw: string | null): Settings => joinRecord(plait, parseRecord(plait, raw)) as unknown as Settings;

export const serializeSettings = (s: Settings): string => serializeRecord(plait, { page: s, params: s });

export const validateSettings = (s: Settings): string[] => plait.validate(s, s.unit);

/** A plait-params function applied to a whole record: the page settings come through unchanged. */
const onParams = (s: Settings, p: PlaitBlockParams): Settings => ({ ...s, ...p });

export const resolveSettings = (s: Settings): Settings => onParams(s, sizing.resolveSettings(s));

export const setSizeBy = (s: Settings, sizeBy: sizing.SizeBy): Settings => onParams(s, sizing.setSizeBy(s, sizeBy));

export const setCordMode = (s: Settings, cordMode: sizing.CordMode): Settings => onParams(s, sizing.setCordMode(s, cordMode));

export const fieldText = (s: Settings, f: sizing.Field): string => sizing.fieldText(s, f, s.unit);

export const editField = (s: Settings, f: sizing.Field, text: string): Settings => onParams(s, sizing.editField(s, f, text, s.unit));

export const fillPrintable = (s: Settings): Settings => onParams(s, sizing.fillPrintable(s, (content) => printableBox(s, content)));

export const plaitLayout = (s: Settings) => blockLayout(plait, s, s);

export const plaitSvg = (s: Settings, mode: 'file' | 'fluid'): string => blockSvg(plait, s, plait.size(s), mode);

export const plaitPdf = <D extends PdfSink>(s: Settings, create: (opts: PdfDocOptions) => D): D => blockPdf(plait, s, s, create);

export const downloadName = (s: Settings, ext: string): string => plait.filename(s, s.unit, ext);

export const plaitCaption = (p: PlaitParams, unit: Unit, scale: number, area?: Box): string =>
  footerCaption(plaitLabel(p, unit, area), scale);
