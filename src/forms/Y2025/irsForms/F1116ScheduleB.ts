import { Field, FillInstructions } from 'ustaxes/core/pdfFiller'
import {
  ForeignTaxCreditCarryoverYear,
  ForeignTaxCreditCategory
} from 'ustaxes/core/data'
import { FormTag } from 'ustaxes/core/irsForms/Form'
import F1040Attachment from './F1040Attachment'
import F1040 from './F1040'
import { f1116sbFields } from './ForeignFormFields'
import { buildInstructions, nonZero } from './ForeignFormHelpers'
import F1116, { ForeignTaxCreditMode } from './F1116'

export default class F1116ScheduleB extends F1040Attachment {
  tag: FormTag = 'f1116sb'
  sequenceIndex = 31
  category: ForeignTaxCreditCategory
  mode: ForeignTaxCreditMode

  constructor(
    f1040: F1040,
    category: ForeignTaxCreditCategory = 'general',
    mode: ForeignTaxCreditMode = 'regular'
  ) {
    super(f1040)
    this.category = category
    this.mode = mode
    this.sequenceIndex = mode === 'amt' ? 34 : 31
  }

  private entries = () =>
    (this.f1040.info.foreignTaxCredits ?? []).filter(
      (entry) => entry.category === this.category
    )

  copies = (): F1116ScheduleB[] => {
    if (this.category !== 'general') return []
    const hasPassiveCarryover = new F1116ScheduleB(
      this.f1040,
      'passive',
      this.mode
    ).isNeeded()
    return hasPassiveCarryover
      ? [new F1116ScheduleB(this.f1040, 'passive', this.mode)]
      : []
  }

  private priorCarryover = (): number =>
    this.entries().reduce(
      (sum, entry) =>
        sum +
        (this.mode === 'amt'
          ? entry.amtCarryoverFromPriorYear ?? entry.carryoverFromPriorYear ?? 0
          : entry.carryoverFromPriorYear ?? 0),
      0
    )

  private priorCarryoverBuckets = (): Record<
    ForeignTaxCreditCarryoverYear,
    number
  > => {
    const buckets = emptyCarryoverBuckets()
    for (const entry of this.entries()) {
      const entryBuckets =
        this.mode === 'amt'
          ? entry.amtCarryoverFromPriorYearByColumn ??
            entry.carryoverFromPriorYearByColumn
          : entry.carryoverFromPriorYearByColumn

      if (entryBuckets !== undefined && entryBuckets.length > 0) {
        for (const bucket of entryBuckets) {
          buckets[bucket.precedingTaxYear] += bucket.amount
        }
        continue
      }

      buckets['1st'] +=
        this.mode === 'amt'
          ? entry.amtCarryoverFromPriorYear ?? entry.carryoverFromPriorYear ?? 0
          : entry.carryoverFromPriorYear ?? 0
    }
    return buckets
  }

  private nextCarryover = (): number =>
    this.remainingPriorCarryover() + this.currentYearCarryover()

  private currentYearForeignTaxes = (): number =>
    this.entries().reduce(
      (sum, entry) => sum + entry.foreignTaxesPaidOrAccrued,
      0
    )

  private currentYearCreditUsed = (): number =>
    new F1116(this.f1040, this.category, this.mode).credit()

  private priorCarryoverUsed = (): number =>
    Math.min(
      this.priorCarryover(),
      Math.max(0, this.currentYearCreditUsed() - this.currentYearForeignTaxes())
    )

  private priorCarryoverUsedBuckets = (): Record<
    ForeignTaxCreditCarryoverYear,
    number
  > => {
    const remainingUse = { amount: this.priorCarryoverUsed() }
    const buckets = this.priorCarryoverBuckets()
    const used = emptyCarryoverBuckets()

    for (const year of carryoverYears) {
      if (remainingUse.amount <= 0) break
      const amountUsed = Math.min(buckets[year], remainingUse.amount)
      used[year] = amountUsed
      remainingUse.amount -= amountUsed
    }

    return used
  }

  private remainingPriorCarryoverBuckets = (): Record<
    ForeignTaxCreditCarryoverYear,
    number
  > => {
    const buckets = this.priorCarryoverBuckets()
    const used = this.priorCarryoverUsedBuckets()
    const remaining = emptyCarryoverBuckets()
    for (const year of carryoverYears) {
      remaining[year] = Math.max(0, buckets[year] - used[year])
    }
    return remaining
  }

  private remainingPriorCarryover = (): number =>
    Math.max(0, this.priorCarryover() - this.priorCarryoverUsed())

  private currentYearCarryover = (): number =>
    Math.max(0, this.currentYearForeignTaxes() - this.currentYearCreditUsed())

  isNeeded = (): boolean =>
    this.entries().length > 0 &&
    (this.priorCarryover() > 0 || this.nextCarryover() > 0)

  fields = (): Field[] => []

  fillInstructions = (): FillInstructions => {
    const prior = this.priorCarryover()
    const priorUsed = this.priorCarryoverUsed()
    const currentGenerated = this.currentYearCarryover()
    const next = this.nextCarryover()
    const priorBuckets = this.priorCarryoverBuckets()
    const priorUsedBuckets = this.priorCarryoverUsedBuckets()
    const remainingPriorBuckets = this.remainingPriorCarryoverBuckets()
    const values = {
      'topmostSubform[0].Page1[0].Pg1Header[0].f1_01[0]': '25',
      'topmostSubform[0].Page1[0].f1_06[0]': this.f1040.namesString(),
      'topmostSubform[0].Page1[0].f1_07[0]':
        this.f1040.info.taxPayer.primaryPerson.ssid,
      'topmostSubform[0].Page1[0].CheckboxA-B_ReadOrder[0].c1_01[0]': false,
      'topmostSubform[0].Page1[0].CheckboxA-B_ReadOrder[0].c1_01[1]': false,
      'topmostSubform[0].Page1[0].CheckboxC-D_ReadOrder[0].c1_01[0]':
        this.category === 'passive',
      'topmostSubform[0].Page1[0].CheckboxC-D_ReadOrder[0].c1_01[1]':
        this.category === 'general',
      ...carryoverBucketValues('Line1', priorBuckets),
      'topmostSubform[0].Page2[0].Table_Page2[0].Line1[0].f2_07[0]':
        nonZero(prior),
      ...carryoverBucketValues('Line3', priorBuckets),
      'topmostSubform[0].Page2[0].Table_Page2[0].Line3[0].f2_68[0]':
        nonZero(prior),
      ...carryoverBucketValues('Line4', priorUsedBuckets, -1),
      'topmostSubform[0].Page2[0].Table_Page2[0].Line4[0].f2_75[0]': nonZero(
        priorUsed === 0 ? 0 : -priorUsed
      ),
      'topmostSubform[0].Page2[0].Table_Page2[0].Line6[0].f2_88[0]':
        nonZero(currentGenerated),
      'topmostSubform[0].Page2[0].Table_Page2[0].Line6[0].f2_89[0]':
        nonZero(currentGenerated),
      ...carryoverBucketValues('Line8', remainingPriorBuckets),
      'topmostSubform[0].Page2[0].Table_Page2[0].Line8[0].f2_102[0]':
        nonZero(currentGenerated),
      'topmostSubform[0].Page2[0].Table_Page2[0].Line8[0].f2_103[0]':
        nonZero(next)
    }
    return buildInstructions(f1116sbFields, values)
  }
}

const carryoverYears: ForeignTaxCreditCarryoverYear[] = [
  '10th',
  '9th',
  '8th',
  '7th',
  '6th',
  '5th',
  '4th',
  '3rd',
  '2nd',
  '1st'
]

const emptyCarryoverBuckets = (): Record<
  ForeignTaxCreditCarryoverYear,
  number
> => ({
  '10th': 0,
  '9th': 0,
  '8th': 0,
  '7th': 0,
  '6th': 0,
  '5th': 0,
  '4th': 0,
  '3rd': 0,
  '2nd': 0,
  '1st': 0
})

const page1FieldStartByLine = {
  Line1: 10,
  Line3: 71,
  Line4: 78,
  Line8: 106
} as const

const page2FieldStartByLine = {
  Line1: 1,
  Line3: 62,
  Line4: 69,
  Line8: 97
} as const

const carryoverBucketValues = (
  line: keyof typeof page1FieldStartByLine,
  buckets: Record<ForeignTaxCreditCarryoverYear, number>,
  sign = 1
): Record<string, number | string | undefined> => {
  const values: Record<string, number | string | undefined> = {}

  for (let index = 0; index < carryoverYears.length; index += 1) {
    const year = carryoverYears[index]
    const amount = buckets[year] * sign
    if (index <= 5) {
      values[
        `topmostSubform[0].Page1[0].Table_Page1[0].${line}[0].f1_${
          page1FieldStartByLine[line] + index
        }[0]`
      ] = nonZero(amount)
    } else {
      const fieldNumber = page2FieldStartByLine[line] + index - 6 + 1
      values[
        `topmostSubform[0].Page2[0].Table_Page2[0].${line}[0].f2_${padPage2FieldNumber(
          fieldNumber
        )}[0]`
      ] = nonZero(amount)
    }
  }

  const page1Subtotal = carryoverYears
    .slice(0, 6)
    .reduce((sum, year) => sum + buckets[year] * sign, 0)
  values[
    `topmostSubform[0].Page1[0].Table_Page1[0].${line}[0].f1_${
      page1FieldStartByLine[line] + 6
    }[0]`
  ] = nonZero(page1Subtotal)
  values[
    `topmostSubform[0].Page2[0].Table_Page2[0].${line}[0].f2_${padPage2FieldNumber(
      page2FieldStartByLine[line]
    )}[0]`
  ] = nonZero(page1Subtotal)

  return values
}

const padPage2FieldNumber = (fieldNumber: number): string =>
  fieldNumber < 10 ? `0${fieldNumber}` : String(fieldNumber)
