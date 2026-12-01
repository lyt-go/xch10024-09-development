import * as site from './site'
import * as route from './route'
import * as visit from './visit'
import * as weather from './weather'
import * as surface from './surface'
import * as sample from './sample'
import * as note from './note'
import * as location from './location'
import * as photo from './photo'
import * as sketch from './sketch'
import * as species from './species'
import * as hazard from './hazard'
import * as gear from './gear'
import * as draft from './draft'
import * as review from './review'
import * as bundle from './bundle'
import * as bundleitem from './bundleitem'
import * as exportlog from './exportlog'
import * as shift from './shift'

const DOMAINS = {
  site,
  route,
  visit,
  weather,
  surface,
  sample,
  note,
  location,
  photo,
  sketch,
  species,
  hazard,
  gear,
  draft,
  review,
  bundle,
  bundleitem,
  exportlog,
  shift,
}

export function domainFor(key: string) {
  const domain = DOMAINS[key as keyof typeof DOMAINS]
  if (!domain) throw new Error(`没有登记名为 ${key} 的本地领域模块`)
  return domain
}
