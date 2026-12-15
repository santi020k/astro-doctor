import { isIPv4, isIPv6 } from 'node:net'

import { IPV6_GLOBAL_UNICAST, NONPUBLIC_ADDRESSES } from '../analysis/constants.js'

export const isPublicAddress = (address: string): boolean =>
  isIPv4(address)
    ? !NONPUBLIC_ADDRESSES.check(address)
    : isIPv6(address) && IPV6_GLOBAL_UNICAST.check(address, 'ipv6') && !NONPUBLIC_ADDRESSES.check(address, 'ipv6')
