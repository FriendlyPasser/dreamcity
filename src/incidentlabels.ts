import { zh } from './i18n';
import type { IncidentKind } from './incidents';

export const INCIDENT_LABEL: Record<IncidentKind, string> = { fire: zh('火情'), police: zh('警情'), clinic: zh('急病') };
export const RESPONSE_LABEL: Record<IncidentKind, string> = { fire: zh('消防到场时间'), police: zh('治安到场时间'), clinic: zh('医疗到场时间') };
export const responseMinutes = (minutes: number | null) =>
 minutes === null || !Number.isFinite(minutes) ? zh('无法到达') : zh`${minutes.toFixed(1)} 分钟`;
