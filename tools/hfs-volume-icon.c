#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <hfs/hfsplus.h>

char endianness;

int main(int argc,char **argv) {
  if (argc<2) return 2;
  uint16_t endian=1;
  endianness=(*(uint8_t *)&endian==1)? IS_LITTLE_ENDIAN:IS_BIG_ENDIAN;
  io_func *io=openFlatFile(argv[1]);
  if (!io) return 3;
  Volume *v=openVolume(io);
  if (!v) return 4;
  HFSPlusCatalogRecord *record=getRecordFromPath("/",v,NULL,NULL);
  if(!record || record->recordType!=kHFSPlusFolderRecord) return 5;
  HFSPlusCatalogFolder *folder=(HFSPlusCatalogFolder*)record;
  if (argc>2) {
    folder->userInfo.finderFlags|=kHasCustomIcon;
    updateCatalog(v,record);
  }
  printf("FinderFlags = %04x\n",folder->userInfo.finderFlags);
  int status=(folder->userInfo.finderFlags & kHasCustomIcon)?0:6;
  free(record);
  closeVolume(v);
  CLOSE(io);
  return status;
}
