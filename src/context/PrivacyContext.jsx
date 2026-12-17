import { createContext, useContext } from 'react'

const PrivacyContext = createContext({ hideAmounts: false })

export function PrivacyProvider({ hideAmounts = false, children }) {
  return (
    <PrivacyContext.Provider value={{ hideAmounts }}>
      {children}
    </PrivacyContext.Provider>
  )
}

export function usePrivacy() {
  return useContext(PrivacyContext)
}

export default PrivacyContext
