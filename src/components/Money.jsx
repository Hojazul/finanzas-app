import { usePrivacy } from '../context/PrivacyContext'
import { formatMoney } from '../lib/privacy'

export default function Money({
  amount,
  currency,
  signed = false,
  className,
  prefix,
  suffix,
}) {
  const { hideAmounts } = usePrivacy()
  return (
    <span className={className}>
      {prefix}
      {formatMoney(amount, currency, { hidden: hideAmounts, signed })}
      {suffix}
    </span>
  )
}
