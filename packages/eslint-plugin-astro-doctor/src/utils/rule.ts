import type { AstroDoctorRule } from '../types.js'

export const createRule = (rule: AstroDoctorRule): AstroDoctorRule => rule

export const isAstroFile = (filename: string): boolean => filename.endsWith('.astro')
