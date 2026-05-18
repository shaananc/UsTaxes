import { Field, FillInstructions } from 'ustaxes/core/pdfFiller'
import {
  FilingStatus,
  ForeignTaxCreditCategory,
  ForeignTaxCreditCountryBreakdown
} from 'ustaxes/core/data'
import { FormTag } from 'ustaxes/core/irsForms/Form'
import F1040Attachment from './F1040Attachment'
import F1040 from './F1040'
import { f1116Fields } from './ForeignFormFields'
import { buildInstructions, nonZero } from './ForeignFormHelpers'
import SDQualifiedAndCapGains from './worksheets/SDQualifiedAndCapGains'
import ScheduleDTaxWorksheet from './worksheets/ScheduleDTaxWorksheet'

export type ForeignTaxCreditMode = 'regular' | 'amt'

const adjustmentExceptionThresholds: Record<FilingStatus, number> = {
  [FilingStatus.MFJ]: 394600,
  [FilingStatus.MFS]: 197300,
  [FilingStatus.HOH]: 197300,
  [FilingStatus.S]: 197300,
  [FilingStatus.W]: 394600
}

const decimalRatio = (value: number): string | undefined =>
  value === 0 ? undefined : value.toFixed(4)

type CountryColumn = Required<
  Pick<
    ForeignTaxCreditCountryBreakdown,
    'country' | 'grossIncome' | 'deductions' | 'foreignTaxesPaidOrAccrued'
  >
> &
  Pick<
    ForeignTaxCreditCountryBreakdown,
    | 'foreignTaxesPaidOrAccruedForeignCurrency'
    | 'foreignTaxesPaidOrAccruedDate'
    | 'foreignTaxesPaidOrAccruedKind'
  >

export default class F1116 extends F1040Attachment {
  tag: FormTag = 'f1116'
  sequenceIndex = 30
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
    this.sequenceIndex = mode === 'amt' ? 33 : 30
  }

  private entries = () =>
    (this.f1040.info.foreignTaxCredits ?? []).filter(
      (entry) => entry.category === this.category
    )

  private countryColumns = (): CountryColumn[] =>
    this.entries()
      .flatMap((entry) =>
        (
          entry.countryBreakdown ?? [
            {
              country: entry.country,
              grossIncome: entry.grossIncome,
              deductions: entry.deductions,
              foreignTaxesPaidOrAccrued: entry.foreignTaxesPaidOrAccrued,
              foreignTaxesPaidOrAccruedForeignCurrency:
                entry.foreignTaxesPaidOrAccruedForeignCurrency,
              foreignTaxesPaidOrAccruedDate:
                entry.foreignTaxesPaidOrAccruedDate,
              foreignTaxesPaidOrAccruedKind: entry.foreignTaxesPaidOrAccruedKind
            }
          ]
        ).map((breakdown) => ({
          country: breakdown.country,
          grossIncome: breakdown.grossIncome,
          deductions: breakdown.deductions ?? 0,
          foreignTaxesPaidOrAccrued: breakdown.foreignTaxesPaidOrAccrued ?? 0,
          foreignTaxesPaidOrAccruedForeignCurrency:
            breakdown.foreignTaxesPaidOrAccruedForeignCurrency,
          foreignTaxesPaidOrAccruedDate:
            breakdown.foreignTaxesPaidOrAccruedDate,
          foreignTaxesPaidOrAccruedKind: breakdown.foreignTaxesPaidOrAccruedKind
        }))
      )
      .slice(0, 3)

  private residentCountry = (): string | undefined =>
    this.f1040.info.taxPayer.primaryPerson.address.foreignCountry

  copies = (): F1116[] => {
    if (this.category !== 'general') return []
    const hasPassive = (this.f1040.info.foreignTaxCredits ?? []).some(
      (entry) => entry.category === 'passive'
    )
    return hasPassive ? [new F1116(this.f1040, 'passive', this.mode)] : []
  }

  isNeeded = (): boolean => this.entries().length > 0

  grossIncome = (): number =>
    this.entries().reduce((sum, entry) => sum + entry.grossIncome, 0)

  deductions = (): number =>
    this.directDeductions() + this.allocatedDeductions()

  directDeductions = (): number =>
    this.entries().reduce((sum, entry) => sum + (entry.deductions ?? 0), 0)

  grossIncomeFromAllSources = (): number => {
    const generalCategoryForeignGross = (
      this.f1040.info.foreignTaxCredits ?? []
    )
      .filter((entry) => entry.category === 'general')
      .reduce((sum, entry) => sum + entry.grossIncome, 0)
    const rentalGrossIncome = this.f1040.scheduleE.l23a()
    const otherGrossIncome =
      (this.f1040.l2b() ?? 0) +
      (this.f1040.l3b() ?? 0) +
      (this.f1040.l7a() ?? 0) +
      Math.max(0, this.f1040.schedule1.l8z())
    return generalCategoryForeignGross + rentalGrossIncome + otherGrossIncome
  }

  allocationRatio = (): number => {
    const allSources = this.grossIncomeFromAllSources()
    if (allSources <= 0 || this.grossIncome() <= 0) return 0
    return Math.min(1, this.grossIncome() / allSources)
  }

  allocatedDeductions = (): number => {
    if (this.mode === 'amt') return 0
    return this.f1040.l12e() * this.allocationRatio()
  }

  private allocatedDeductionsForColumn = (column: CountryColumn): number => {
    if (this.mode === 'amt') return 0
    const allSources = this.grossIncomeFromAllSources()
    if (allSources <= 0 || column.grossIncome <= 0) return 0
    return this.f1040.l12e() * Math.min(1, column.grossIncome / allSources)
  }

  private allocationRatioForColumn = (
    column: CountryColumn
  ): string | undefined => {
    if (this.mode === 'amt') return undefined
    const allSources = this.grossIncomeFromAllSources()
    if (allSources <= 0 || column.grossIncome <= 0) return undefined
    return decimalRatio(Math.min(1, column.grossIncome / allSources))
  }

  private deductionsForColumn = (column: CountryColumn): number =>
    column.deductions + this.allocatedDeductionsForColumn(column)

  foreignTaxes = (): number =>
    this.entries().reduce(
      (sum, entry) => sum + entry.foreignTaxesPaidOrAccrued,
      0
    )

  carryoverFromPriorYear = (): number =>
    this.entries().reduce(
      (sum, entry) =>
        sum +
        (this.mode === 'amt'
          ? entry.amtCarryoverFromPriorYear ?? entry.carryoverFromPriorYear ?? 0
          : entry.carryoverFromPriorYear ?? 0),
      0
    )

  totalForeignTaxesAvailable = (): number =>
    this.foreignTaxes() + this.carryoverFromPriorYear()

  qualifiedDividendAndCapitalGainAdjustmentIncome = (): number =>
    this.entries().reduce(
      (sum, entry) =>
        sum + (entry.qualifiedDividendAndCapitalGainAdjustmentIncome ?? 0),
      0
    )

  qualifiedDividendCapitalGainAdjustmentThresholdLine = (): number => {
    if (this.mode === 'amt') {
      return this.f1040.f6251.part3().l17 ?? 0
    }
    if (this.f1040.scheduleD.computeTaxOnDTaxWorksheet()) {
      return new ScheduleDTaxWorksheet(this.f1040).l18()
    }
    return new SDQualifiedAndCapGains(this.f1040).l5()
  }

  qualifiesForQualifiedDividendCapitalGainAdjustmentException = (): boolean => {
    const adjustmentIncome =
      this.qualifiedDividendAndCapitalGainAdjustmentIncome()
    if (adjustmentIncome <= 0) return true
    if (adjustmentIncome >= 20000) return false

    const threshold =
      this.mode === 'amt'
        ? 239100
        : adjustmentExceptionThresholds[this.f1040.info.taxPayer.filingStatus]
    return (
      this.qualifiedDividendCapitalGainAdjustmentThresholdLine() <= threshold
    )
  }

  assertQualifiedDividendCapitalGainAdjustmentHandled = (): void => {
    if (!this.qualifiesForQualifiedDividendCapitalGainAdjustmentException()) {
      throw new Error(
        `Form 1116 ${this.mode} ${this.category} has foreign-source qualified dividend/capital gain income that requires adjustment worksheet handling.`
      )
    }
  }

  foreignTaxableIncome = (): number => this.grossIncome() - this.deductions()

  taxableIncome = (): number => this.f1040.l15()
  amtTaxableIncome = (): number => this.f1040.f6251.l4() ?? 0

  limitationTaxableIncome = (): number =>
    this.mode === 'amt' ? this.amtTaxableIncome() : this.taxableIncome()

  netForeignSourceTaxableIncome = (): number => this.foreignTaxableIncome()

  limitationRatio = (): number => {
    const taxableIncome = this.limitationTaxableIncome()
    const netForeignIncome = this.netForeignSourceTaxableIncome()
    if (taxableIncome <= 0 || netForeignIncome <= 0) return 0
    return Math.min(1, netForeignIncome / taxableIncome)
  }

  taxBeforeCredits = (): number =>
    this.mode === 'amt'
      ? this.f1040.f6251.l7() ?? 0
      : (this.f1040.l16() ?? 0) + this.f1040.schedule2.l1z()

  maximumCredit = (): number => this.taxBeforeCredits() * this.limitationRatio()

  credit = (): number => {
    const maximumCredit = this.maximumCredit()
    if (maximumCredit <= 0) return 0

    if (this.entries().some((entry) => entry.creditOverride !== undefined)) {
      const override = this.entries().reduce(
        (sum, entry) => sum + (entry.creditOverride ?? 0),
        0
      )
      return Math.min(override, maximumCredit)
    }
    return Math.min(this.totalForeignTaxesAvailable(), maximumCredit)
  }

  private countryList = (): string =>
    this.entries()
      .map((entry) => entry.country)
      .filter(
        (country, index, countries) => countries.indexOf(country) === index
      )
      .join(', ')

  private summaryCredit = (category: ForeignTaxCreditCategory): number =>
    new F1116(this.f1040, category, this.mode).credit()

  private summaryTotalCredit = (): number =>
    (['passive', 'general'] as const).reduce(
      (sum, category) => sum + this.summaryCredit(category),
      0
    )

  private isSummaryForm = (): boolean => this.category === 'general'

  fields = (): Field[] => []

  fillInstructions = (): FillInstructions => {
    this.assertQualifiedDividendCapitalGainAdjustmentHandled()
    const [colA, colB, colC] = this.countryColumns() as [
      CountryColumn | undefined,
      CountryColumn | undefined,
      CountryColumn | undefined
    ]
    const country = (column: CountryColumn | undefined): string | undefined =>
      column?.country
    const grossIncome = (
      column: CountryColumn | undefined
    ): number | undefined => nonZero(column?.grossIncome)
    const directDeductions = (
      column: CountryColumn | undefined
    ): number | undefined => nonZero(column?.deductions)
    const allocationRatio = (
      column: CountryColumn | undefined
    ): string | undefined =>
      column === undefined ? undefined : this.allocationRatioForColumn(column)
    const allocatedDeductions = (
      column: CountryColumn | undefined
    ): number | undefined =>
      column === undefined
        ? undefined
        : nonZero(this.allocatedDeductionsForColumn(column))
    const deductions = (
      column: CountryColumn | undefined
    ): number | undefined =>
      column === undefined
        ? undefined
        : nonZero(this.deductionsForColumn(column))
    const taxColumns = this.countryColumns().filter(
      (column) => column.foreignTaxesPaidOrAccrued > 0
    )
    const taxKindIndex = (
      column: CountryColumn | undefined,
      offset: number
    ): number => {
      const kind = column?.foreignTaxesPaidOrAccruedKind ?? 'other'
      return (
        {
          dividends: 0,
          rents: 1,
          interest: 2,
          other: 3
        }[kind] + offset
      )
    }
    const taxRow = (
      column: CountryColumn | undefined
    ): [
      string | undefined,
      string | undefined,
      number | undefined,
      number | undefined,
      number | undefined,
      number | undefined,
      number | undefined,
      number | undefined,
      number | undefined,
      number | undefined
    ] => {
      const values: [
        string | undefined,
        string | undefined,
        number | undefined,
        number | undefined,
        number | undefined,
        number | undefined,
        number | undefined,
        number | undefined,
        number | undefined,
        number | undefined
      ] = [
        country(column),
        column?.foreignTaxesPaidOrAccruedDate,
        undefined,
        undefined,
        undefined,
        undefined,
        undefined,
        undefined,
        undefined,
        undefined
      ]
      if (column === undefined) return values
      values[taxKindIndex(column, 2)] = nonZero(
        column.foreignTaxesPaidOrAccruedForeignCurrency
      )
      values[taxKindIndex(column, 6)] = nonZero(
        column.foreignTaxesPaidOrAccrued
      )
      return values
    }
    const [
      taxA1,
      taxA2,
      taxA3,
      taxA4,
      taxA5,
      taxA6,
      taxA7,
      taxA8,
      taxA9,
      taxA10
    ] = taxRow(taxColumns[0])
    const [
      taxB1,
      taxB2,
      taxB3,
      taxB4,
      taxB5,
      taxB6,
      taxB7,
      taxB8,
      taxB9,
      taxB10
    ] = taxRow(taxColumns[1])
    const [
      taxC1,
      taxC2,
      taxC3,
      taxC4,
      taxC5,
      taxC6,
      taxC7,
      taxC8,
      taxC9,
      taxC10
    ] = taxRow(taxColumns[2])
    const values = {
      'topmostSubform[0].Page1[0].f1_01[0]': this.f1040.namesString(),
      'topmostSubform[0].Page1[0].f1_02[0]':
        this.f1040.info.taxPayer.primaryPerson.ssid,
      'topmostSubform[0].Page1[0].LineA-B_ReadOrder[0].c1_1[0]': false,
      'topmostSubform[0].Page1[0].LineA-B_ReadOrder[0].c1_1[1]': false,
      'topmostSubform[0].Page1[0].LineC-D_ReadOrder[0].c1_1[0]':
        this.category === 'passive',
      'topmostSubform[0].Page1[0].LineC-D_ReadOrder[0].c1_1[1]':
        this.category === 'general',
      'topmostSubform[0].Page1[0].f1_03[0]': this.residentCountry(),
      'topmostSubform[0].Page1[0].Table_Part1_LinesI-1a[0].Rowi[0].f1_04[0]':
        country(colA),
      'topmostSubform[0].Page1[0].Table_Part1_LinesI-1a[0].Rowi[0].f1_05[0]':
        country(colB),
      'topmostSubform[0].Page1[0].Table_Part1_LinesI-1a[0].Rowi[0].f1_06[0]':
        country(colC),
      'topmostSubform[0].Page1[0].Table_Part1_LinesI-1a[0].Line1a[0].ColA[0].f1_10[0]':
        grossIncome(colA),
      'topmostSubform[0].Page1[0].Table_Part1_LinesI-1a[0].Line1a[0].ColB[0].f1_11[0]':
        grossIncome(colB),
      'topmostSubform[0].Page1[0].Table_Part1_LinesI-1a[0].Line1a[0].ColC[0].f1_12[0]':
        grossIncome(colC),
      'topmostSubform[0].Page1[0].f1_13[0]': nonZero(this.grossIncome()),
      'topmostSubform[0].Page1[0].Table_Part1_Lines2-6[0].Line2[0].f1_14[0]':
        directDeductions(colA),
      'topmostSubform[0].Page1[0].Table_Part1_Lines2-6[0].Line2[0].f1_15[0]':
        directDeductions(colB),
      'topmostSubform[0].Page1[0].Table_Part1_Lines2-6[0].Line2[0].f1_16[0]':
        directDeductions(colC),
      'topmostSubform[0].Page1[0].Table_Part1_Lines2-6[0].Line3a[0].f1_17[0]':
        nonZero(this.mode === 'regular' ? this.f1040.l12e() : undefined),
      'topmostSubform[0].Page1[0].Table_Part1_Lines2-6[0].Line3c[0].f1_23[0]':
        nonZero(this.mode === 'regular' ? this.f1040.l12e() : undefined),
      'topmostSubform[0].Page1[0].Table_Part1_Lines2-6[0].Line3d[0].f1_26[0]':
        grossIncome(colA),
      'topmostSubform[0].Page1[0].Table_Part1_Lines2-6[0].Line3d[0].f1_27[0]':
        grossIncome(colB),
      'topmostSubform[0].Page1[0].Table_Part1_Lines2-6[0].Line3d[0].f1_28[0]':
        grossIncome(colC),
      'topmostSubform[0].Page1[0].Table_Part1_Lines2-6[0].Line3e[0].f1_29[0]':
        nonZero(
          this.mode === 'regular' ? this.grossIncomeFromAllSources() : undefined
        ),
      'topmostSubform[0].Page1[0].Table_Part1_Lines2-6[0].Line3e[0].f1_30[0]':
        nonZero(
          this.mode === 'regular' && colB !== undefined
            ? this.grossIncomeFromAllSources()
            : undefined
        ),
      'topmostSubform[0].Page1[0].Table_Part1_Lines2-6[0].Line3e[0].f1_31[0]':
        nonZero(
          this.mode === 'regular' && colC !== undefined
            ? this.grossIncomeFromAllSources()
            : undefined
        ),
      'topmostSubform[0].Page1[0].Table_Part1_Lines2-6[0].Line3f[0].f1_32[0]':
        allocationRatio(colA),
      'topmostSubform[0].Page1[0].Table_Part1_Lines2-6[0].Line3f[0].f1_33[0]':
        allocationRatio(colB),
      'topmostSubform[0].Page1[0].Table_Part1_Lines2-6[0].Line3f[0].f1_34[0]':
        allocationRatio(colC),
      'topmostSubform[0].Page1[0].Table_Part1_Lines2-6[0].Line3g[0].f1_35[0]':
        allocatedDeductions(colA),
      'topmostSubform[0].Page1[0].Table_Part1_Lines2-6[0].Line3g[0].f1_36[0]':
        allocatedDeductions(colB),
      'topmostSubform[0].Page1[0].Table_Part1_Lines2-6[0].Line3g[0].f1_37[0]':
        allocatedDeductions(colC),
      'topmostSubform[0].Page1[0].Table_Part1_Lines2-6[0].Line6[0].f1_47[0]':
        deductions(colA),
      'topmostSubform[0].Page1[0].Table_Part1_Lines2-6[0].Line6[0].f1_48[0]':
        deductions(colB),
      'topmostSubform[0].Page1[0].Table_Part1_Lines2-6[0].Line6[0].f1_49[0]':
        deductions(colC),
      'topmostSubform[0].Page1[0].f1_50[0]': nonZero(
        this.foreignTaxableIncome()
      ),
      'topmostSubform[0].Page1[0].Part2[0].ActiveHeaderElements[0].c1_3[0]':
        true,
      'topmostSubform[0].Page1[0].Table_Part2[0].RowA[0].f1_52[0]': taxA1,
      'topmostSubform[0].Page1[0].Table_Part2[0].RowA[0].f1_53[0]': taxA2,
      'topmostSubform[0].Page1[0].Table_Part2[0].RowA[0].f1_54[0]': taxA3,
      'topmostSubform[0].Page1[0].Table_Part2[0].RowA[0].f1_55[0]': taxA4,
      'topmostSubform[0].Page1[0].Table_Part2[0].RowA[0].f1_56[0]': taxA5,
      'topmostSubform[0].Page1[0].Table_Part2[0].RowA[0].f1_57[0]': taxA6,
      'topmostSubform[0].Page1[0].Table_Part2[0].RowA[0].f1_58[0]': taxA7,
      'topmostSubform[0].Page1[0].Table_Part2[0].RowA[0].f1_59[0]': taxA8,
      'topmostSubform[0].Page1[0].Table_Part2[0].RowA[0].f1_60[0]': taxA9,
      'topmostSubform[0].Page1[0].Table_Part2[0].RowA[0].f1_61[0]': taxA10,
      'topmostSubform[0].Page1[0].Table_Part2[0].RowB[0].f1_62[0]': taxB1,
      'topmostSubform[0].Page1[0].Table_Part2[0].RowB[0].f1_63[0]': taxB2,
      'topmostSubform[0].Page1[0].Table_Part2[0].RowB[0].f1_64[0]': taxB3,
      'topmostSubform[0].Page1[0].Table_Part2[0].RowB[0].f1_65[0]': taxB4,
      'topmostSubform[0].Page1[0].Table_Part2[0].RowB[0].f1_66[0]': taxB5,
      'topmostSubform[0].Page1[0].Table_Part2[0].RowB[0].f1_67[0]': taxB6,
      'topmostSubform[0].Page1[0].Table_Part2[0].RowB[0].f1_68[0]': taxB7,
      'topmostSubform[0].Page1[0].Table_Part2[0].RowB[0].f1_69[0]': taxB8,
      'topmostSubform[0].Page1[0].Table_Part2[0].RowB[0].f1_70[0]': taxB9,
      'topmostSubform[0].Page1[0].Table_Part2[0].RowB[0].f1_71[0]': taxB10,
      'topmostSubform[0].Page1[0].Table_Part2[0].RowC[0].f1_72[0]': taxC1,
      'topmostSubform[0].Page1[0].Table_Part2[0].RowC[0].f1_73[0]': taxC2,
      'topmostSubform[0].Page1[0].Table_Part2[0].RowC[0].f1_74[0]': taxC3,
      'topmostSubform[0].Page1[0].Table_Part2[0].RowC[0].f1_75[0]': taxC4,
      'topmostSubform[0].Page1[0].Table_Part2[0].RowC[0].f1_76[0]': taxC5,
      'topmostSubform[0].Page1[0].Table_Part2[0].RowC[0].f1_77[0]': taxC6,
      'topmostSubform[0].Page1[0].Table_Part2[0].RowC[0].f1_78[0]': taxC7,
      'topmostSubform[0].Page1[0].Table_Part2[0].RowC[0].f1_79[0]': taxC8,
      'topmostSubform[0].Page1[0].Table_Part2[0].RowC[0].f1_80[0]': taxC9,
      'topmostSubform[0].Page1[0].Table_Part2[0].RowC[0].f1_81[0]': taxC10,
      'topmostSubform[0].Page1[0].f1_82[0]': nonZero(this.foreignTaxes()),
      'topmostSubform[0].Page2[0].Line9_ReadOrder[0].f2_01[0]': nonZero(
        this.foreignTaxes()
      ),
      'topmostSubform[0].Page2[0].f2_02[0]': nonZero(
        this.carryoverFromPriorYear()
      ),
      'topmostSubform[0].Page2[0].f2_03[0]': nonZero(
        this.foreignTaxes() + this.carryoverFromPriorYear()
      ),
      'topmostSubform[0].Page2[0].f2_06[0]': nonZero(
        this.totalForeignTaxesAvailable()
      ),
      'topmostSubform[0].Page2[0].Line15_ReadOrder[0].f2_07[0]': nonZero(
        this.foreignTaxableIncome()
      ),
      'topmostSubform[0].Page2[0].f2_09[0]': nonZero(
        this.netForeignSourceTaxableIncome()
      ),
      'topmostSubform[0].Page2[0].f2_10[0]': nonZero(
        this.limitationTaxableIncome()
      ),
      'topmostSubform[0].Page2[0].f2_11[0]': nonZero(this.limitationRatio()),
      'topmostSubform[0].Page2[0].f2_12[0]': nonZero(this.taxBeforeCredits()),
      'topmostSubform[0].Page2[0].f2_13[0]': nonZero(this.maximumCredit()),
      'topmostSubform[0].Page2[0].f2_15[0]': nonZero(this.maximumCredit()),
      'topmostSubform[0].Page2[0].f2_16[0]': nonZero(this.credit()),
      'topmostSubform[0].Page2[0].f2_19[0]': nonZero(
        this.isSummaryForm()
          ? this.summaryCredit('passive')
          : this.category === 'passive'
          ? this.credit()
          : 0
      ),
      'topmostSubform[0].Page2[0].f2_20[0]': nonZero(
        this.isSummaryForm()
          ? this.summaryCredit('general')
          : this.category === 'general'
          ? this.credit()
          : 0
      ),
      'topmostSubform[0].Page2[0].f2_24[0]': nonZero(
        this.isSummaryForm() ? this.summaryTotalCredit() : this.credit()
      ),
      'topmostSubform[0].Page2[0].f2_25[0]': nonZero(
        this.isSummaryForm() ? this.summaryTotalCredit() : this.credit()
      ),
      'topmostSubform[0].Page2[0].f2_27[0]': nonZero(
        this.isSummaryForm() ? this.summaryTotalCredit() : this.credit()
      )
    }
    return buildInstructions(f1116Fields, values)
  }
}
