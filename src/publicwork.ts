import type { Kind } from './core';

export const PUBLIC_JOB = 10, QUALIFIED_PUBLIC_JOB = 11, JOB_BUCKETS = QUALIFIED_PUBLIC_JOB+1;
export const PUBLIC_PAYROLL_SHARE = .6;
export const qualifiedJob = (z: number) => z === 7 || z === QUALIFIED_PUBLIC_JOB;
export const lineWorkId = (id: number) => 2**31+id;
export const transitWorkLine = (id: number) => id >= 2**31 ? id-2**31 : undefined;
export type PublicWork = { id: number; z: number; jobs: number; road: number };
export type Staffing = { jobs: number; filled: number; factor: number; z: number; road: number };
export type StaffFactor = (id: number) => number;
export const fullStaff: StaffFactor = () => 1;
export const staffFactor = (filled: number, jobs: number) => jobs ? Math.max(.5, Math.min(1, filled/jobs)) : .5;
export const cultureStaffExempt = (k: Kind) => k === 'shrine' || k === 'bathhouse' || k === 'community';
