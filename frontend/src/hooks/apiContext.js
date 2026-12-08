import { createContext, useContext } from 'react'

/** What a realm does when a request finds the session gone (401): show its sign in page. */
export const ApiContext = createContext({ onUnauthorized: () => {} })

export const useApiContext = () => useContext(ApiContext)
