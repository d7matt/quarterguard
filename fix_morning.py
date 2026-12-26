p='src/components/reports/MorningReport.tsx'
s=open(p,encoding='utf-8').read()
old='''               onClick={() => {
                 const csv = `Metric,Value\\nTotal Active Guards,${licencePack.totalGuards}\\nVerified NIN/Vetting,${licencePack.vettedCount}\\nNSSF Compliant,${licencePack.nssfCount}\\nActive Sites,${licencePack.activeSites}\\nFirearm Movements (30d),${licencePack.firearmMovementCount}\\nCompliance Status,${licencePack.complianceStatus}`;
                 const blob = new Blob([csv], { type: 'text/csv' });
                 const url = URL.createObjectURL(blob);
                 const a = document.createElement('a');
                 a.href = url;
                 a.download = `Police_Licence_Pack_${new Date().toISOString().slice(0,10)}.csv`;
                 a.click();
               }}'''
new='''               onClick={async () => {
                 const csv = `Metric,Value\\nTotal Active Guards,${licencePack.totalGuards}\\nVerified NIN/Vetting,${licencePack.vettedCount}\\nNSSF Compliant,${licencePack.nssfCount}\\nActive Sites,${licencePack.activeSites}\\nFirearm Movements (30d),${licencePack.firearmMovementCount}\\nCompliance Status,${licencePack.complianceStatus}`;
                 const fileName = `Police_Licence_Pack_${new Date().toISOString().slice(0,10)}.csv`;
                 if (Capacitor.isNativePlatform()) {
                   try {
                     const savedFile = await Filesystem.writeFile({ path: fileName, data: btoa(csv), directory: Directory.Cache, encoding: "utf8" });
                     await Share.share({ title: "Police Licence Pack CSV", url: savedFile.uri, dialogTitle: "Share CSV" });
                     return;
                   } catch (err) { console.warn("Native CSV share failed, falling back", err); }
                 }
                 const blob = new Blob([csv], { type: 'text/csv' });
                 const url = URL.createObjectURL(blob);
                 const a = document.createElement('a');
                 a.href = url;
                 a.download = fileName;
                 a.click();
               }}'''
assert old in s, "old not found"
s=s.replace(old,new)
open(p,'w',encoding='utf-8').write(s)
print("done")
PY