import _ from 'lodash'
import { MatrixRow } from './ScheduleE'
import F1040Attachment from './F1040Attachment'
import { Field, FillInstructions } from 'ustaxes/core/pdfFiller'
import { f8582Fields } from './ForeignFormFields'
import { buildInstructions, nonZero } from './ForeignFormHelpers'

/** Maximum special allowance for active participation in rental real estate. */
const MAX_SPECIAL_ALLOWANCE = 25000

/** AGI at which the $25,000 special allowance begins phasing out. */
const PHASE_OUT_START = 100000

/**
 * Form 8582 — Passive Activity Loss Limitations (simplified active-participation path).
 *
 * Implements the $25,000 special allowance for rental real estate losses
 * where the taxpayer actively participates. The full passive activity rules
 * for other activities (general partnerships, passive S-corps, etc.) are
 * not yet implemented; their losses are treated as fully disallowed.
 */
export default class F8582 extends F1040Attachment {
  tag = 'f8582'
  sequenceIndex = 27

  /**
   * MAGI for the $25,000 rental loss allowance.
   * Simplified direct-entry path: approximate MAGI from non-passive income
   * so Schedule E can ask Form 8582 for the allowed loss without recursing
   * through final AGI back into Schedule E.
   */
  private magi = (): number =>
    this.f1040.l1z() +
    (this.f1040.l2b() ?? 0) +
    (this.f1040.l3b() ?? 0) +
    (this.f1040.l4b() ?? 0) +
    (this.f1040.l5b() ?? 0) +
    (this.f1040.l6b() ?? 0) +
    (this.f1040.l7a() ?? 0) +
    (this.f1040.schedule1.l1() ?? 0) +
    (this.f1040.schedule1.l2a() ?? 0) +
    (this.f1040.schedule1.l3() ?? 0) +
    (this.f1040.schedule1.l4() ?? 0) +
    (this.f1040.schedule1.l6() ?? 0) +
    (this.f1040.schedule1.l7() ?? 0) +
    this.f1040.schedule1.l9()

  /**
   * Maximum rental real estate loss allowed under the $25,000 special allowance.
   * The allowance phases out at 50 cents per dollar when MAGI exceeds $100,000,
   * reaching zero at MAGI ≥ $150,000.
   */
  private specialAllowance = (): number => {
    const magi = Math.round(this.magi())
    const phaseOutReduction = Math.max(0, (magi - PHASE_OUT_START) * 0.5)
    return Math.max(0, MAX_SPECIAL_ALLOWANCE - phaseOutReduction)
  }

  /**
   * Net income / (loss) per rental property before the passive limitation.
   * Positive = profit, negative = loss.
   */
  private rentalNet = (): MatrixRow => this.f1040.scheduleE.rentalNet()

  /**
   * Total net rental losses (sum of negative values, expressed as positive).
   */
  private totalRentalLosses = (): number =>
    _.sum(
      this.rentalNet()
        .filter((v): v is number => v !== undefined && v < 0)
        .map((v) => -v)
    )

  /**
   * Allowed rental loss, limited to the $25,000 special allowance.
   */
  private allowedLoss = (): number =>
    Math.round(Math.min(this.totalRentalLosses(), this.specialAllowance()))

  /**
   * Deductible real estate loss per property after applying the passive limitation.
   * Losses are scaled proportionally across properties when total losses exceed the allowance.
   */
  deductibleRealEstateLossAfterLimitation = (): MatrixRow => {
    const net = this.rentalNet()
    const totalLoss = this.totalRentalLosses()
    const allowed = this.allowedLoss()

    if (totalLoss === 0) {
      return net.map(() => undefined) as MatrixRow
    }

    const scale = allowed / totalLoss

    return net.map((v) => {
      if (v === undefined || v >= 0) return undefined
      return Math.round(v * scale)
    }) as MatrixRow
  }

  isNeeded = (): boolean => this.totalRentalLosses() > 0

  fields = (): Field[] => []
  fillInstructions = (): FillInstructions => {
    const loss = this.totalRentalLosses()
    const allowed = this.allowedLoss()
    const unallowed = Math.max(0, loss - allowed)
    const magi = Math.round(this.magi())
    const phaseOutRemaining = Math.max(0, 150000 - magi)
    const specialAllowance = Math.round(Math.min(25000, phaseOutRemaining / 2))
    const activityName =
      this.f1040.info.realEstate[0]?.address.address ?? 'Rental real estate'
    const scheduleLine = 'Schedule E, line 22'
    const values = {
      'topmostSubform[0].Page1[0].f1_01[0]': this.f1040.namesString(),
      'topmostSubform[0].Page1[0].f1_02[0]':
        this.f1040.info.taxPayer.primaryPerson.ssid,
      'topmostSubform[0].Page1[0].f1_04[0]': nonZero(loss),
      'topmostSubform[0].Page1[0].f1_06[0]': nonZero(-loss),
      'topmostSubform[0].Page1[0].f1_11[0]': nonZero(-loss),
      'topmostSubform[0].Page1[0].f1_12[0]': nonZero(loss),
      'topmostSubform[0].Page1[0].f1_13[0]': 150000,
      'topmostSubform[0].Page1[0].f1_14[0]': nonZero(Math.round(magi)),
      'topmostSubform[0].Page1[0].f1_15[0]': nonZero(
        Math.round(phaseOutRemaining)
      ),
      'topmostSubform[0].Page1[0].f1_16[0]': nonZero(specialAllowance),
      'topmostSubform[0].Page1[0].f1_17[0]': nonZero(allowed),
      'topmostSubform[0].Page1[0].f1_19[0]': nonZero(allowed),
      'topmostSubform[0].Page1[0].Table_Part4[0].Row1[0].f1_20[0]':
        activityName,
      'topmostSubform[0].Page1[0].Table_Part4[0].Row1[0].f1_22[0]':
        nonZero(loss),
      'topmostSubform[0].Page1[0].Table_Part4[0].Row1[0].f1_25[0]':
        nonZero(loss),
      'topmostSubform[0].Page1[0].Table_Part4[0].Row6[0].f1_51[0]':
        nonZero(loss),
      'topmostSubform[0].Page1[0].Table_Part4[0].Row6[0].f1_54[0]':
        nonZero(loss),
      'topmostSubform[0].Page2[0].Table_Part6[0].Row1[0].f2_36[0]':
        activityName,
      'topmostSubform[0].Page2[0].Table_Part6[0].Row1[0].f2_37[0]':
        scheduleLine,
      'topmostSubform[0].Page2[0].Table_Part6[0].Row1[0].f2_38[0]':
        nonZero(loss),
      'topmostSubform[0].Page2[0].Table_Part6[0].Row1[0].f2_39[0]': '1.00',
      'topmostSubform[0].Page2[0].Table_Part6[0].Row1[0].f2_40[0]':
        nonZero(allowed),
      'topmostSubform[0].Page2[0].Table_Part6[0].Row1[0].f2_41[0]':
        nonZero(unallowed),
      'topmostSubform[0].Page2[0].f2_66[0]': nonZero(loss),
      'topmostSubform[0].Page2[0].f2_67[0]': '1.00',
      'topmostSubform[0].Page2[0].f2_68[0]': nonZero(allowed),
      'topmostSubform[0].Page2[0].f2_69[0]': nonZero(unallowed),
      'topmostSubform[0].Page2[0].Table_PartVIII[0].Row1[0].f2_98[0]':
        activityName,
      'topmostSubform[0].Page2[0].Table_PartVIII[0].Row1[0].f2_99[0]':
        scheduleLine,
      'topmostSubform[0].Page2[0].Table_PartVIII[0].Row1[0].f2_100[0]':
        nonZero(loss),
      'topmostSubform[0].Page2[0].Table_PartVIII[0].Row1[0].f2_101[0]':
        nonZero(unallowed),
      'topmostSubform[0].Page2[0].Table_PartVIII[0].Row1[0].f2_102[0]':
        nonZero(allowed),
      'topmostSubform[0].Page2[0].f2_123[0]': nonZero(loss),
      'topmostSubform[0].Page2[0].f2_124[0]': nonZero(unallowed),
      'topmostSubform[0].Page2[0].f2_125[0]': nonZero(allowed)
    }
    return buildInstructions(f8582Fields, values)
  }
}
