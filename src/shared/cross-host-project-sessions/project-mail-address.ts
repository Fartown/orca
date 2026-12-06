import * as z from 'zod'
import {
  isOrcaSessionId,
  parseOrcaSessionAddress
} from '../agent-session/identity/orca-session-address'
import { lazyZodSchema } from '../schema/lazy-zod-schema'

const MAX_PROJECT_MAIL_ADDRESS_LENGTH = 256

export function isProjectMailTerminalAddress(address: string): boolean {
  return address.length <= MAX_PROJECT_MAIL_ADDRESS_LENGTH && /^term_[A-Za-z0-9_-]+$/u.test(address)
}

export function isProjectMailAddress(address: string): boolean {
  return (
    address.length <= MAX_PROJECT_MAIL_ADDRESS_LENGTH &&
    (parseOrcaSessionAddress(address) !== null || isProjectMailTerminalAddress(address))
  )
}

export const ProjectMailAddressSchema = lazyZodSchema(() => z.string().refine(isProjectMailAddress))
export const ProjectMailAgentSessionIdSchema = lazyZodSchema(() =>
  z
    .string()
    .max(MAX_PROJECT_MAIL_ADDRESS_LENGTH)
    .refine((value): boolean => isOrcaSessionId(value))
)
