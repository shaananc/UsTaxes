import { Field, FillInstructions } from 'ustaxes/core/pdfFiller'
import { ForeignFinancialAsset } from 'ustaxes/core/data'
import { FormTag } from 'ustaxes/core/irsForms/Form'
import F1040Attachment from './F1040Attachment'
import F1040 from './F1040'
import { f8938Fields } from './ForeignFormFields'
import { buildInstructions, nonZero } from './ForeignFormHelpers'
import { CURRENT_YEAR } from '../data/federal'

const isAccount = (asset: ForeignFinancialAsset): boolean =>
  asset.assetType === 'deposit' || asset.assetType === 'custodial'

const exchangeRate = (asset: ForeignFinancialAsset): string | undefined =>
  asset.exchangeRate === undefined ? undefined : String(asset.exchangeRate)

const isUsExchangeRateSource = (source: string): boolean =>
  /\b(u\.?s\.?|united states|irs|treasury)\b/i.test(source)

const exchangeRateSource = (asset: ForeignFinancialAsset): string | undefined =>
  asset.exchangeRateSource === undefined ||
  isUsExchangeRateSource(asset.exchangeRateSource)
    ? undefined
    : asset.exchangeRateSource

const currency = (asset: ForeignFinancialAsset): string | undefined =>
  asset.currency

const moreThan200k = (asset: ForeignFinancialAsset): number | undefined =>
  asset.maximumValue > 200000 ? asset.maximumValue : undefined

const valueBucket = (
  asset: ForeignFinancialAsset | undefined,
  low: number,
  high: number
): boolean => {
  if (asset === undefined) return false
  return asset.maximumValue >= low && asset.maximumValue <= high
}

export default class F8938 extends F1040Attachment {
  tag: FormTag = 'f8938'
  sequenceIndex = 74
  continuationIndex?: number

  constructor(f1040: F1040, continuationIndex?: number) {
    super(f1040)
    this.continuationIndex = continuationIndex
    this.sequenceIndex = continuationIndex === undefined ? 74 : 75
  }

  private assets = (): ForeignFinancialAsset[] =>
    this.f1040.info.foreignFinancialAssets ?? []

  isNeeded = (): boolean => this.assets().length > 0

  private accountAssets = (): ForeignFinancialAsset[] =>
    this.assets().filter(isAccount)

  private otherAssets = (): ForeignFinancialAsset[] =>
    this.assets().filter((asset) => !isAccount(asset))

  copies = (): F8938[] =>
    Array.from({ length: this.additionalStatementCount() }, (_, index) => {
      return new F8938(this.f1040, index)
    })

  additionalStatementCount = (): number =>
    this.continuationIndex === undefined
      ? Math.max(
          this.accountAssets().length - 1,
          this.otherAssets().length - 1,
          0
        )
      : 0

  private accountForPage = (): ForeignFinancialAsset | undefined =>
    this.accountAssets()[
      this.continuationIndex === undefined ? 0 : this.continuationIndex + 1
    ]

  private otherAssetForPage = (): ForeignFinancialAsset | undefined =>
    this.otherAssets()[
      this.continuationIndex === undefined ? 0 : this.continuationIndex + 1
    ]

  private maxValue = (): number =>
    this.assets().reduce((sum, asset) => sum + asset.maximumValue, 0)

  private yearEndValue = (): number =>
    this.assets().reduce((sum, asset) => sum + asset.yearEndValue, 0)

  private otherAssetDividendIncome = (): number => {
    const otherAssetNames = new Set(
      this.otherAssets().flatMap((asset) =>
        [asset.description, asset.institution].filter(
          (value): value is string => value !== undefined
        )
      )
    )
    return this.f1040
      .f1099Divs()
      .filter((dividend) => otherAssetNames.has(dividend.payer))
      .reduce((sum, dividend) => sum + dividend.form.dividends, 0)
  }

  fields = (): Field[] => []

  fillInstructions = (): FillInstructions => {
    const firstAccount = this.accountForPage()
    const firstOther = this.otherAssetForPage()
    const additionalStatementCount = this.additionalStatementCount()
    const taxYearSuffix = String(CURRENT_YEAR).slice(2)
    const accountCount = this.accountAssets().length
    const otherAssetCount = this.otherAssets().length
    const accountMaximumValue = this.accountAssets().reduce(
      (sum, asset) => sum + asset.maximumValue,
      0
    )
    const otherAssetMaximumValue = this.otherAssets().reduce(
      (sum, asset) => sum + asset.maximumValue,
      0
    )
    const values = {
      'topmostSubform[0].Page1[0].Pg1Header[0].f1_01[0]': taxYearSuffix,
      'topmostSubform[0].Page1[0].c1_1[0]': additionalStatementCount > 0,
      'topmostSubform[0].Page1[0].f1_06[0]': nonZero(additionalStatementCount),
      'topmostSubform[0].Page1[0].f1_07[0]': this.f1040.namesString(),
      'topmostSubform[0].Page1[0].f1_08[0]':
        this.f1040.info.taxPayer.primaryPerson.ssid,
      'topmostSubform[0].Page1[0].c1_2[0]': true,
      'topmostSubform[0].Page1[0].f1_11[0]': accountCount,
      'topmostSubform[0].Page1[0].f1_12[0]': nonZero(accountMaximumValue),
      'topmostSubform[0].Page1[0].f1_13[0]': undefined,
      'topmostSubform[0].Page1[0].f1_14[0]': undefined,
      'topmostSubform[0].Page1[0].c1_3[0]': false,
      'topmostSubform[0].Page1[0].c1_3[1]': true,
      'topmostSubform[0].Page1[0].f1_15[0]': otherAssetCount,
      'topmostSubform[0].Page1[0].f1_16[0]': nonZero(otherAssetMaximumValue),
      'topmostSubform[0].Page1[0].c1_4[0]': false,
      'topmostSubform[0].Page1[0].c1_4[1]': true,
      'topmostSubform[0].Page1[0].Table_Part3[0].BodyRow14b[0].f1_41[0]':
        nonZero(this.otherAssetDividendIncome()),
      'topmostSubform[0].Page1[0].Table_Part3[0].BodyRow14b[0].f1_42[0]':
        this.otherAssetDividendIncome() > 0 ? 'Form 1040, line 3b' : undefined,
      'topmostSubform[0].Page1[0].Table_Part3[0].BodyRow14b[0].f1_43[0]':
        this.otherAssetDividendIncome() > 0 ? 'Schedule B, line 5' : undefined,
      'topmostSubform[0].Page2[0].Line20_ReadOrder[0].c2_1[0]':
        firstAccount?.assetType === 'deposit',
      'topmostSubform[0].Page2[0].Line20_ReadOrder[0].c2_1[1]':
        firstAccount?.assetType === 'custodial',
      'topmostSubform[0].Page2[0].f2_01[0]':
        firstAccount?.accountNumber ?? firstAccount?.description,
      'topmostSubform[0].Page2[0].c2_2[0]': false,
      'topmostSubform[0].Page2[0].c2_3[0]': false,
      'topmostSubform[0].Page2[0].c2_4[0]':
        firstAccount?.jointlyOwnedWithSpouse ?? false,
      'topmostSubform[0].Page2[0].c2_5[0]':
        firstAccount?.noTaxItemReported ?? false,
      'topmostSubform[0].Page2[0].f2_02[0]': firstAccount?.maximumValue,
      'topmostSubform[0].Page2[0].c2_6[0]': firstAccount !== undefined,
      'topmostSubform[0].Page2[0].c2_6[1]': false,
      'topmostSubform[0].Page2[0].f2_03[0]':
        firstAccount === undefined ? undefined : currency(firstAccount),
      'topmostSubform[0].Page2[0].f2_04[0]':
        firstAccount === undefined ? undefined : exchangeRate(firstAccount),
      'topmostSubform[0].Page2[0].f2_05[0]':
        firstAccount === undefined
          ? undefined
          : exchangeRateSource(firstAccount),
      'topmostSubform[0].Page2[0].f2_06[0]': firstAccount?.institution,
      'topmostSubform[0].Page2[0].f2_11[0]': firstAccount?.mailingAddress,
      'topmostSubform[0].Page2[0].f2_12[0]':
        firstAccount?.mailingCityProvinceCountryPostalCode,
      'topmostSubform[0].Page2[0].f2_13[0]': firstOther?.description,
      'topmostSubform[0].Page2[0].f2_14[0]':
        firstOther?.accountNumber ?? firstOther?.institution,
      'topmostSubform[0].Page2[0].c2_7[0]':
        firstOther?.jointlyOwnedWithSpouse ?? false,
      'topmostSubform[0].Page2[0].c2_8[0]':
        firstOther?.noTaxItemReported ?? false,
      'topmostSubform[0].Page2[0].c2_9[0]': valueBucket(firstOther, 0, 50000),
      'topmostSubform[0].Page2[0].c2_9[1]': valueBucket(
        firstOther,
        50001,
        100000
      ),
      'topmostSubform[0].Page2[0].c2_9[2]': valueBucket(
        firstOther,
        100001,
        150000
      ),
      'topmostSubform[0].Page2[0].c2_9[3]': valueBucket(
        firstOther,
        150001,
        200000
      ),
      'topmostSubform[0].Page2[0].f2_17[0]':
        firstOther === undefined ? undefined : moreThan200k(firstOther),
      'topmostSubform[0].Page2[0].c2_10[0]': firstOther !== undefined,
      'topmostSubform[0].Page2[0].c2_10[1]': false,
      'topmostSubform[0].Page2[0].f2_18[0]':
        firstOther === undefined ? undefined : currency(firstOther),
      'topmostSubform[0].Page2[0].f2_19[0]':
        firstOther === undefined ? undefined : exchangeRate(firstOther),
      'topmostSubform[0].Page2[0].f2_20[0]':
        firstOther === undefined ? undefined : exchangeRateSource(firstOther),
      'topmostSubform[0].Page2[0].f2_21[0]':
        firstOther?.assetType === 'stock' ? firstOther.description : undefined,
      'topmostSubform[0].Page2[0].c2_11[1]': firstOther?.assetType === 'stock',
      'topmostSubform[0].Page2[0].f2_26[0]':
        firstOther?.assetType === 'stock'
          ? firstOther.mailingAddress
          : undefined,
      'topmostSubform[0].Page2[0].f2_27[0]':
        firstOther?.assetType === 'stock'
          ? firstOther.mailingCityProvinceCountryPostalCode
          : undefined,
      'topmostSubform[0].Page2[0].f2_28[0]':
        firstOther !== undefined && firstOther.assetType !== 'stock'
          ? firstOther.institution ?? firstOther.description
          : undefined,
      'topmostSubform[0].Page2[0].c2_12[0]':
        firstOther !== undefined && firstOther.assetType !== 'stock',
      'topmostSubform[0].Page2[0].c2_13[3]':
        firstOther?.assetType === 'pension',
      'topmostSubform[0].Page2[0].c2_14[1]':
        firstOther !== undefined && firstOther.assetType !== 'stock',
      'topmostSubform[0].Page2[0].f2_29[0]':
        firstOther !== undefined && firstOther.assetType !== 'stock'
          ? firstOther.mailingAddress
          : undefined,
      'topmostSubform[0].Page2[0].f2_30[0]':
        firstOther !== undefined && firstOther.assetType !== 'stock'
          ? firstOther.mailingCityProvinceCountryPostalCode
          : undefined
    }
    return buildInstructions(f8938Fields, values)
  }
}
