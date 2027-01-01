use std::{env, fs, path::Path};
use chem_model::{import_cdxml, export::{export_cdxml, export_mol_v3000}};
fn main() {
    let a: Vec<String> = env::args().collect();
    let (src, out) = (Path::new(&a[1]), Path::new(&a[2]));
    fs::create_dir_all(out).unwrap();
    for e in fs::read_dir(src).unwrap() {
        let p = e.unwrap().path();
        if p.extension().is_none_or(|x| x != "cdxml") { continue; }
        let n = p.file_stem().unwrap().to_string_lossy().to_string();
        let w = |ext: &str, s: String| fs::write(out.join(format!("{n}.{ext}")), s).unwrap();
        let text = String::from_utf8_lossy(&fs::read(&p).unwrap()).into_owned();
        let r = std::panic::catch_unwind(|| -> Result<(), String> {
            let s = import_cdxml(&text).map_err(|e| format!("open: {e}"))?;
            w("open", format!("{} {}", s.atoms.len(), s.bonds.len()));
            match export_mol_v3000(&s) { Ok(m) => w("mol1", m), Err(e) => w("mol1err", e.to_string()) }
            let x = export_cdxml(&s).map_err(|e| format!("save: {e}"))?;
            w("saved.cdxml", x.clone());
            let s2 = import_cdxml(&x).map_err(|e| format!("reopen: {e}"))?;
            match export_mol_v3000(&s2) { Ok(m) => w("mol2", m), Err(e) => w("mol2err", e.to_string()) }
            Ok(())
        });
        match r { Ok(Ok(())) => {}, Ok(Err(e)) => w("err", e), Err(_) => w("err", "panic".into()) }
    }
}
