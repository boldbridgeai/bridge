// A folder of a kit's standing in for a Mac's /Volumes (server/disks.js), with what macOS says of what's
// in it (`mount`, `hdiutil info`): two drives of yours (one only read, as a camera's card can be, and
// one with brackets in its name), a network share, an app's installer (a disk image opened to be read
// only), a disk image of your own that can be written to, and two that macOS hides, its Recovery and
// one with a name of its own. disks(dir) makes them in dir: { env, yours, notYours }.
import fs from 'node:fs'
import path from 'node:path'

export function disks(dir) {
  const vols = path.join(dir, 'Volumes')
  const says = path.join(dir, 'disks-said')
  const at = (n) => path.join(vols, n)
  const yours = ['T7 (Work)', 'Camera Card', 'Team Share', 'Vault']
  const notYours = ['Recovery', 'Creedence11M6270.SECUREPKITRUSTSTORE', 'Paint Studio (Beta) 2.1 Installer']
  for (const n of [...yours, ...notYours]) fs.mkdirSync(at(n), { recursive: true })
  fs.mkdirSync(says, { recursive: true })
  fs.writeFileSync(path.join(says, 'mount'), `${[
    '/dev/disk3s1s1 on / (apfs, sealed, local, read-only, journaled)',
    '/dev/disk3s6 on /System/Volumes/VM (apfs, local, noexec, journaled, noatime, nobrowse)',
    `/dev/disk3s3 on ${at('Recovery')} (apfs, local, journaled, nobrowse)`,
    `/dev/disk5s1 on ${at('Creedence11M6270.SECUREPKITRUSTSTORE')} (apfs, sealed, local, read-only, journaled, nobrowse)`,
    `/dev/disk6s1 on ${at('T7 (Work)')} (apfs, local, journaled)`,
    `/dev/disk7s1 on ${at('Camera Card')} (ntfs, local, read-only, noowners)`,
    `//sam@nas/team on ${at('Team Share')} (smbfs, nodev, nosuid, mounted by sam)`,
    `/dev/disk8s1 on ${at('Vault')} (apfs, local, nodev, nosuid, journaled, noowners, mounted by sam)`,
    `/dev/disk4s1 on ${at('Paint Studio (Beta) 2.1 Installer')} (hfs, local, nodev, nosuid, read-only, noowners, quarantine, mounted by sam)`,
  ].join('\n')}\n`)
  const image = (file, writeable, disk, name) => ['================================================', `image-path      : /Users/jane/${file}`, `writeable       : ${writeable}`, 'autodiskmount   : TRUE', `/dev/${disk}\tGUID_partition_scheme\t`, `/dev/${disk}s1\t48465300-0000-11AA-AA11-00306543ECAC\t${at(name)}`]
  fs.writeFileSync(path.join(says, 'hdiutil'), `${['framework       : 710', 'driver          : 710', ...image('Paint.dmg', 'false', 'disk4', 'Paint Studio (Beta) 2.1 Installer'), ...image('Vault.sparsebundle', 'true', 'disk8', 'Vault')].join('\n')}\n`)
  return { env: { BRIDGE_VOLUMES: vols, BRIDGE_TEST_DISKS: says }, vols, yours, notYours }
}
