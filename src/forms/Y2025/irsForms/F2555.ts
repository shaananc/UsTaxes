import F1040Attachment from './F1040Attachment'
import { Field, FillInstructions } from 'ustaxes/core/pdfFiller'
import { FormTag } from 'ustaxes/core/irsForms/Form'
import { f2555Fields } from './ForeignFormFields'
import { addressString, buildInstructions, nonZero } from './ForeignFormHelpers'

/**
 * Impacts EIC, 1040 instructions L27 step 1 squestion 4
 */
export default class F2555 extends F1040Attachment {
  tag: FormTag = 'f2555'
  sequenceIndex = 34

  private info = () => this.f1040.info.foreignEarnedIncome

  isNeeded = (): boolean =>
    this.info() !== undefined ||
    (this.f1040.info.otherIncome?.foreignEarnedIncomeExclusion ?? 0) > 0

  private wages = (): number => this.info()?.wages ?? 0
  private qualifyingDays = (): number => this.info()?.qualifyingDays ?? 365
  private exclusion = (): number =>
    this.info()?.exclusion ??
    this.f1040.info.otherIncome?.foreignEarnedIncomeExclusion ??
    0
  private housingExclusion = (): number => this.info()?.housingExclusion ?? 0
  private housingDeduction = (): number => this.info()?.housingDeduction ?? 0

  /**
   * Line 3: Amount from the Foreign Earned Income Tax Worksheet line 3.
   * Equals taxable income (Form 1040 line 15) reduced by the FEIE,
   * used as the income base for computing tax on qualified dividends
   * and capital gains when the taxpayer claims foreign earned income exclusion.
   * Full FEIE worksheet computation is not implemented; this approximates
   * line 3 as max(0, l15 - foreignEarnedIncomeExclusion).
   */
  l3 = (): number | undefined => {
    const feie = this.f1040.info.otherIncome?.foreignEarnedIncomeExclusion
    if (feie === undefined) return undefined
    return Math.max(0, this.f1040.l15() - feie)
  }

  // TODO - required from 6251
  l36 = (): number => 0

  // TODO - required from 6251
  l42 = (): number => 0

  // TODO - required from 6251 & 8812
  l45 = (): number => this.exclusion()

  // TODO - required from 6251 & 8812
  l50 = (): number => this.housingDeduction()

  fields = (): Field[] => []
  fillInstructions = (): FillInstructions => {
    const info = this.info()
    const housing = this.housingExclusion() > 0 || this.housingDeduction() > 0
    const daysRatio = this.qualifyingDays() >= 365 ? '1.000' : undefined
    const maxExclusion = 130000
    const limitedExclusion = Math.min(maxExclusion, this.wages())
    const values = {
      'topmostSubform[0].Page1[0].f1_1[0]': this.f1040.namesString(),
      'topmostSubform[0].Page1[0].f1_2[0]':
        this.f1040.info.taxPayer.primaryPerson.ssid,
      'topmostSubform[0].Page1[0].f1_3[0]': addressString(
        info?.foreignAddress ?? this.f1040.info.taxPayer.primaryPerson.address
      ),
      'topmostSubform[0].Page1[0].f1_4[0]':
        info?.occupation ??
        this.f1040.occupation(this.f1040.info.taxPayer.primaryPerson.role),
      'topmostSubform[0].Page1[0].f1_5[0]': info?.employerName,
      'topmostSubform[0].Page1[0].f1_7[0]': addressString(
        info?.employerAddress
      ),
      'topmostSubform[0].Page1[0].c1_1[0]': true,
      'topmostSubform[0].Page1[0].f1_12[0]': 'United States',
      'topmostSubform[0].Page1[0].f1_17[0]':
        info?.taxHome ?? info?.foreignCountry,
      'topmostSubform[0].Page1[0].f1_50[0]': info?.bonaFideResidenceStart,
      'topmostSubform[0].Page1[0].f1_51[0]': info?.bonaFideResidenceEnd,
      'topmostSubform[0].Page1[0].c1_21[0]': true,
      'topmostSubform[0].Page1[0].c1_23[1]': true,
      'topmostSubform[0].Page2[0].f2_1[0]': info?.physicalPresenceStart,
      'topmostSubform[0].Page2[0].f2_2[0]': info?.physicalPresenceEnd,
      'topmostSubform[0].Page2[0].f2_3[0]': info?.foreignCountry,
      'topmostSubform[0].Page2[0].f2_28[0]': nonZero(this.wages()),
      'topmostSubform[0].Page2[0].f2_46[0]': nonZero(this.wages()),
      'topmostSubform[0].Page2[0].f2_48[0]': nonZero(this.wages()),
      'topmostSubform[0].Page3[0].Line27TagCorrectingSubform[0].f3_1[0]':
        nonZero(this.wages()),
      'topmostSubform[0].Page3[0].c3_1[0]': housing,
      'topmostSubform[0].Page3[0].c3_1[1]': !housing,
      'topmostSubform[0].Page3[0].f3_11[0]': nonZero(this.housingExclusion()),
      'topmostSubform[0].Page3[0].f3_12[0]': maxExclusion,
      'topmostSubform[0].Page3[0].f3_13[0]': this.qualifyingDays(),
      'topmostSubform[0].Page3[0].f3_15[0]': daysRatio?.slice(0, 1),
      'topmostSubform[0].Page3[0].f3_16[0]': daysRatio?.slice(2),
      'topmostSubform[0].Page3[0].f3_17[0]': limitedExclusion,
      'topmostSubform[0].Page3[0].f3_18[0]': this.wages(),
      'topmostSubform[0].Page3[0].f3_19[0]': nonZero(this.exclusion()),
      'topmostSubform[0].Page3[0].f3_20[0]': nonZero(
        this.housingExclusion() + this.exclusion()
      ),
      'topmostSubform[0].Page3[0].f3_22[0]': nonZero(this.l45()),
      'topmostSubform[0].Page3[0].f3_25[0]': nonZero(this.l50())
    }
    return buildInstructions(f2555Fields, values)
  }
}
