import { createContext, useContext } from 'react'

const PreferencesContext = createContext({
  showMethodTag: true,
  showCategoryTag: true,
  setShowMethodTag: () => {},
  setShowCategoryTag: () => {},
})

export function PreferencesProvider({ value, children }) {
  return (
    <PreferencesContext.Provider value={value}>{children}</PreferencesContext.Provider>
  )
}

export function usePreferences() {
  return useContext(PreferencesContext)
}

export default PreferencesContext
