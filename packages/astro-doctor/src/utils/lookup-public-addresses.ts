import { lookup } from 'node:dns'
import type { LookupFunction } from 'node:net'

import { NONPUBLIC_ADDRESS_REASON } from '../analysis/constants.js'

import { isPublicAddress } from './is-public-address.js'

export const lookupPublicAddresses: LookupFunction = (hostname, options, callback) => {
  lookup(hostname, { ...options, all: true }, (error, addresses) => {
    if (error) {
      callback(error, [])
      return
    }

    const [first] = addresses
    if (!first || addresses.some(record => !isPublicAddress(record.address))) {
      callback(new Error(NONPUBLIC_ADDRESS_REASON), [])
      return
    }

    if (options.all) callback(null, addresses)
    else callback(null, first.address, first.family)
  })
}
