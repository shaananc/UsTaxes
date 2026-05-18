import { Address } from 'ustaxes/core/data'
import {
  checkbox,
  FillInstruction,
  FillInstructions,
  radio,
  RadioSelect,
  text
} from 'ustaxes/core/pdfFiller'
import { PdfFieldDef } from './ForeignFormFields'

type FieldValue = string | number | boolean | RadioSelect | undefined

export const addressString = (address?: Address): string | undefined => {
  if (address === undefined) return undefined
  return [
    address.address,
    address.aptNo,
    address.city,
    address.state ?? address.province,
    address.zip ?? address.postalCode,
    address.foreignCountry
  ]
    .filter((part) => part !== undefined && part !== '')
    .join(', ')
}

export const nonZero = (amount?: number): number | undefined =>
  amount !== undefined && amount !== 0 ? amount : undefined

export const buildInstructions = (
  fields: PdfFieldDef[],
  values: Record<string, FieldValue>
): FillInstructions =>
  fields.map((field): FillInstruction => {
    const value = values[field.name]
    if (field.type === 'checkbox') {
      return checkbox(field.name, value as boolean | undefined)
    }
    if (field.type === 'radio') {
      return radio(field.name, value as RadioSelect | undefined)
    }
    return text(field.name, value as string | number | undefined)
  })
