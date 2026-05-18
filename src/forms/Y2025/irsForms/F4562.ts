import { Field, FillInstructions } from 'ustaxes/core/pdfFiller'
import { RentalDepreciationAsset } from 'ustaxes/core/data'
import { FormTag } from 'ustaxes/core/irsForms/Form'
import F1040Attachment from './F1040Attachment'
import { f4562Fields } from './ForeignFormFields'
import { buildInstructions, nonZero } from './ForeignFormHelpers'

export default class F4562 extends F1040Attachment {
  tag: FormTag = 'f4562'
  sequenceIndex = 27

  private assets = () => this.f1040.info.rentalDepreciationAssets ?? []

  private assetsForLine = (
    line: RentalDepreciationAsset['form4562Line']
  ): RentalDepreciationAsset[] =>
    this.assets().filter(
      (asset) => (asset.form4562Line ?? 'currentYear') === line
    )

  isNeeded = (): boolean => this.depreciation() > 0

  depreciation = (line?: RentalDepreciationAsset['form4562Line']): number =>
    (line === undefined ? this.assets() : this.assetsForLine(line)).reduce(
      (sum, asset) => sum + asset.depreciationDeduction,
      0
    )

  fields = (): Field[] => []

  fillInstructions = (): FillInstructions => {
    const asset: RentalDepreciationAsset | undefined =
      this.assetsForLine('currentYear').at(0)
    const values = {
      'topmostSubform[0].Page1[0].f1_1[0]': this.f1040.namesString(),
      'topmostSubform[0].Page1[0].f1_2[0]': 'Rental',
      'topmostSubform[0].Page1[0].f1_3[0]':
        this.f1040.info.taxPayer.primaryPerson.ssid,
      'topmostSubform[0].Page1[0].f1_24[0]': nonZero(
        this.depreciation('otherDepreciation')
      ),
      'topmostSubform[0].Page1[0].f1_25[0]': nonZero(
        this.depreciation('priorYearMacrs')
      ),
      'topmostSubform[0].Page1[0].SectionBTable[0].Line19h[0].f1_68[0]':
        asset?.description,
      'topmostSubform[0].Page1[0].SectionBTable[0].Line19h[0].f1_69[0]':
        asset?.datePlacedInService,
      'topmostSubform[0].Page1[0].SectionBTable[0].Line19h[0].f1_70[0]':
        asset?.costOrBasis,
      'topmostSubform[0].Page1[0].SectionBTable[0].Line19h[0].f1_71[0]':
        asset?.businessUsePercent ?? 100,
      'topmostSubform[0].Page1[0].SectionBTable[0].Line19h[0].f1_72[0]':
        asset?.recoveryPeriod,
      'topmostSubform[0].Page1[0].SectionBTable[0].Line19h[0].f1_73[0]':
        asset?.convention,
      'topmostSubform[0].Page1[0].SectionBTable[0].Line19i_1[0].f1_74[0]':
        asset?.method,
      'topmostSubform[0].Page2[0].f2_2[0]': nonZero(this.depreciation())
    }
    return buildInstructions(f4562Fields, values)
  }
}
