# ==============================================================================
# SCRIPT OTOMATISASI EKSTRAKSI ZIP & PEMBUAT MANIFEST DAKWAH SUNNAH
# SINKRONISASI FOLDER _uploads, AUTO-SEQUENCING NOMOR URUT FOLDER, & FIX MULTILINE
# ==============================================================================

import os
import re
import json
import zipfile
import shutil
import sys
import html
from urllib.parse import quote
import yaml  # FIX: Library YAML sekarang benar-benar digunakan

# Kamus pemetaan bulan Hijriah versi bersih NON-PETIK
HIJRIAH_NORMALIZE_MAP = {
    "muharram": "Muharram (1)",
    "muharram (1)": "Muharram (1)",
    "safar": "Safar (2)",
    "safar (2)": "Safar (2)",
    "rabi'ul awwal": "Rabiul Awwal (3)",
    "rabiul awwal": "Rabiul Awwal (3)",
    "rabi'ul awal": "Rabiul Awwal (3)",
    "rabiul awal": "Rabiul Awwal (3)",
    "rabi'ul awwal (3)": "Rabiul Awwal (3)",
    "rabiul awwal (3)": "Rabiul Awwal (3)",
    "rabi'ul akhir": "Rabiul Akhir (4)",
    "rabiul akhir": "Rabiul Akhir (4)",
    "rabi'ul akhir (4)": "Rabiul Akhir (4)",
    "rabiul akhir (4)": "Rabiul Akhir (4)",
    "jumadil awwal": "Jumadil Awwal (5)",
    "jumadil awal": "Jumadil Awwal (5)",
    "jumadil awwal (5)": "Jumadil Awwal (5)",
    "jumadil awal (5)": "Jumadil Awwal (5)",
    "jumadil akhir": "Jumadil Akhir (6)",
    "jumadil akhir (6)": "Jumadil Akhir (6)",
    "rajab": "Rajab (7)",
    "rajab (7)": "Rajab (7)",
    "sya'ban": "Syaban (8)",
    "syaban": "Syaban (8)",
    "sya'ban (8)": "Syaban (8)",
    "syaban (8)": "Syaban (8)",
    "ramadhan": "Ramadhan (9)",
    "ramadhan (9)": "Ramadhan (9)",
    "syawwal": "Syawwal (10)",
    "syawal": "Syawwal (10)",
    "syawwal (10)": "Syawwal (10)",
    "syawal (10)": "Syawwal (10)",
    "dzulqa'dah": "Dzulqadah (11)",
    "dzulqadah": "Dzulqadah (11)",
    "dzulqa'dah (11)": "Dzulqadah (11)",
    "dzulqadah (11)": "Dzulqadah (11)",
    "dzulhijjah": "Dzulhijjah (12)",
    "dzulhijjah (12)": "Dzulhijjah (12)"
}

# Kamus nama kategori resmi versi NON-PETIK
DISPLAY_KATEGORI_MAP = {
    "doa": "Doa",
    "do'a": "Doa",
    "bidah": "Bidah",
    "bid'ah": "Bidah",
    "dzikir": "Dzikir",
    "tauhid": "Tauhid",
    "kitab": "Kitab",
    "sholat": "Sholat",
    "adab": "Adab",
    "akidah": "Akidah",
    "muamalah": "Muamalah",
    "hadits shahih & hasan": "Hadits Shahih & Hasan",
    "hadits dhaif & maudhu": "Hadits Dhaif & Maudhu",
    "sunnah": "Sunnah",
    "tafsir": "Tafsir",
    "syirik": "Syirik",
    "rumah tangga": "Rumah Tangga",
    "reminder": "Reminder",
    "fikih": "Fikih",
    "puasa": "Puasa",
    "manhaj salaf": "Manhaj Salaf",
    "firqah-firqah": "Firqah-Firqah"
}

# Kamus emoji resmi dakwah versi NON-PETIK
KATEGORI_EMOJI_MAP = {
    "doa": "🤲", "bidah": "🚫", "dzikir": "🙌", "tauhid": "☝️",
    "kitab": "📚", "sholat": "🕌", "adab": "✨", "akidah": "🛡️",
    "muamalah": "🤝", "hadits shahih & hasan": "✅", "sunnah": "👤",
    "tafsir": "📖", "syirik": "⚠️", "rumah tangga": "🏠",
    "reminder": "📌", "hadits dhaif & maudhu": "❌", "fikih": "🕋",
    "muharram (1)": "🌙", "safar (2)": "🌙", "rabiul awwal (3)": "🌙",
    "rabiul akhir (4)": "🌙", "jumadil awwal (5)": "🌙", "jumadil akhir (6)": "🌙",
    "rajab (7)": "🌙", "syaban (8)": "🌙", "ramadhan (9)": "🌙",
    "syawwal (10)": "🌙", "dzulqadah (11)": "🌙", "dzulhijjah (12)": "🌙",
    "puasa": "🍽️", "manhaj salaf": "🔥", "firqah-firqah": "‼️"
}

def clean_non_petik(text):
    if not text: return ""
    return text.replace("'", "").replace("’", "").replace("‘", "").strip()

def get_canonical_kategori(kat_str):
    if not kat_str: return "Umum"
    clean_lower = clean_non_petik(kat_str).lower()
    if clean_lower in HIJRIAH_NORMALIZE_MAP: return HIJRIAH_NORMALIZE_MAP[clean_lower]
    if clean_lower in DISPLAY_KATEGORI_MAP: return DISPLAY_KATEGORI_MAP[clean_lower]
    words = clean_lower.split()
    return " ".join([w.capitalize() for w in words]) if words else "Umum"

def parse_frontmatter(md_content):
    meta = {}
    content = md_content
    # FIX: Regex dibuat lebih kebal dengan \r?\n untuk line-break Windows/Linux & match via search
    match = re.search(r"^\s*---\r?\n(.*?)\r?\n---\r?\n(.*)", md_content, re.DOTALL)
    if match:
        yaml_text = match.group(1)
        content = match.group(2).strip()
        try:
            # FIX: Menggunakan pyyaml agar pembacaan multiline & tanda kutip lebih sempurna
            parsed = yaml.safe_load(yaml_text)
            if isinstance(parsed, dict):
                meta = parsed
        except Exception as e:
            print(f"⚠️ PyYAML Gagal, fallback ke parser manual: {e}")
            current_key = None
            for line in yaml_text.splitlines():
                stripped_line = line.strip()
                if not stripped_line or stripped_line.startswith("#"): continue
                
                if ":" in line and not stripped_line.startswith("*") and not stripped_line.startswith("@"):
                    key, val = line.split(":", 1)
                    key = key.strip()
                    val = val.strip().strip("'").strip('"')
                    meta[key] = val
                    current_key = key
                else:
                    if current_key:
                        add_val = stripped_line.strip("'").strip('"')
                        meta[current_key] += " " + add_val
    return meta, content

def extract_all_zips():
    repo_root = os.getcwd()
    posters_root = os.path.join(repo_root, "posters")
    os.makedirs(posters_root, exist_ok=True)

    possible_upload_dirs = [
        os.path.join(repo_root, "_uploads"),
        os.path.join(repo_root, "uploads")
    ]

    for uploads_dir in possible_upload_dirs:
        if not os.path.exists(uploads_dir): continue

        zip_files = [f for f in os.listdir(uploads_dir) if f.lower().endswith(".zip")]
        for zf in zip_files:
            zip_path = os.path.join(uploads_dir, zf)
            slug_name = os.path.splitext(zf)[0]
            base_slug = re.sub(r'-\d{3}$', '', slug_name)
            temp_extract = os.path.join(repo_root, "_temp_extract")

            try:
                if os.path.exists(temp_extract): shutil.rmtree(temp_extract)
                os.makedirs(temp_extract, exist_ok=True)

                with zipfile.ZipFile(zip_path, 'r') as z:
                    z.extractall(temp_extract)

                kat_folder = "umum"
                for r, d, f in os.walk(temp_extract):
                    if "poster.md" in f:
                        with open(os.path.join(r, "poster.md"), "r", encoding="utf-8") as md_f:
                            m, _ = parse_frontmatter(md_f.read())
                            kat_raw = m.get("kategori", "Umum")
                            kat_baku = get_canonical_kategori(kat_raw)
                            kat_folder = clean_non_petik(kat_baku).lower().replace(" ", "-")
                        break

                target_dir = os.path.join(posters_root, kat_folder, base_slug)
                counter = 1
                while os.path.exists(target_dir):
                    target_dir = os.path.join(posters_root, kat_folder, f"{base_slug}-temp{counter}")
                    counter += 1

                os.makedirs(target_dir, exist_ok=True)

                for r, d, f in os.walk(temp_extract):
                    for file_name in f:
                        src_file = os.path.join(r, file_name)
                        dst_file = os.path.join(target_dir, file_name)
                        shutil.copy2(src_file, dst_file)

                shutil.rmtree(temp_extract)
                os.remove(zip_path)
                print(f"✅ Sukses Ekstrak ZIP -> {target_dir}")

            except Exception as e:
                print(f"❌ Gagal memproses {zf}: {e}")
                if os.path.exists(temp_extract): shutil.rmtree(temp_extract)

def fix_folder_sequences(posters_root):
    if not os.path.exists(posters_root): return

    for kat_folder in os.listdir(posters_root):
        kat_path = os.path.join(posters_root, kat_folder)
        if not os.path.isdir(kat_path): continue

        subfolders = [f for f in os.listdir(kat_path) if os.path.isdir(os.path.join(kat_path, f))]

        seen_seqs = set()
        duplicates_or_invalid = []

        for folder in subfolders:
            match = re.search(r'-(\d{3})$', folder)
            if match:
                seq = int(match.group(1))
                if seq in seen_seqs:
                    duplicates_or_invalid.append(folder)
                else:
                    seen_seqs.add(seq)
            else:
                duplicates_or_invalid.append(folder)

        if not duplicates_or_invalid:
            continue

        current_max = max(seen_seqs) if seen_seqs else 0

        for folder in duplicates_or_invalid:
            current_max += 1
            new_seq_str = f"{current_max:03d}"
            
            base_name = re.sub(r'-\d{3}$', '', folder)
            base_name = re.sub(r'-temp\d+$', '', base_name)
            
            new_folder_name = f"{base_name}-{new_seq_str}"
            old_path = os.path.join(kat_path, folder)
            new_path = os.path.join(kat_path, new_folder_name)
            
            while os.path.exists(new_path):
                current_max += 1
                new_seq_str = f"{current_max:03d}"
                new_folder_name = f"{base_name}-{new_seq_str}"
                new_path = os.path.join(kat_path, new_folder_name)

            os.rename(old_path, new_path)
            print(f"🔄 Auto-Urutkan: {kat_folder}/{folder} -> {new_folder_name}")

# ---------- Halaman publik untuk Google (/materi/) + sitemap otomatis ----------
SITUS = "https://file-dakwah-muhram-of.pages.dev"
NAMA_SITUS = "Arsip Dakwah Manhaj Salaf"
CSS = ("body{font:17px/1.7 system-ui,sans-serif;max-width:40rem;margin:auto;padding:1rem;"
       "background:#fff;color:#111}img{max-width:100%;height:auto}h1{line-height:1.3}"
       "a,a:visited{color:#0b57d0}")

def teks_html(md):
    hasil = []
    for blok in re.split(r"\n\s*\n", md.strip()):
        b = html.escape(blok.strip())
        if not b: continue
        b = re.sub(r"\*\*(.+?)\*\*", r"<strong>\1</strong>", b, flags=re.DOTALL)
        b = re.sub(r"(?<![\w*])\*(?!\s)([^*\n]+?)(?<!\s)\*(?![\w*])", r"<strong>\1</strong>", b)
        judul = re.match(r"#+\s*(.+)$", b)
        hasil.append(f"<h2>{judul.group(1)}</h2>" if judul else '<p dir="auto">' + b.replace("\n", "<br>") + "</p>")
    return "\n".join(hasil)

def halaman(url, judul, deskripsi, isi, gambar=None):
    j, d = html.escape(judul), html.escape(deskripsi)
    og = f'<meta property="og:image" content="{gambar}">' if gambar else ""
    return (f'<!doctype html><html lang="id"><head><meta charset="utf-8">'
            f'<meta name="viewport" content="width=device-width,initial-scale=1">'
            f'<title>{j}</title><meta name="description" content="{d}">'
            f'<link rel="canonical" href="{url}"><meta property="og:title" content="{j}">'
            f'<meta property="og:description" content="{d}">{og}<style>{CSS}</style></head><body>'
            f'<nav><a href="/materi/">Semua materi</a> · <a href="/maker">Buka aplikasi</a></nav>{isi}</body></html>')

def tulis(path, teks):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, "w", encoding="utf-8") as f: f.write(teks)

def build_seo(posters):
    shutil.rmtree("materi", ignore_errors=True)  # dibuat ulang, jadi poster terhapus ikut hilang
    data = sorted(posters, key=lambda p: (p["kategori"], str(p["judul"])))
    link = lambda p: f'<li><a href="/materi/{quote(p["path"])}/">{html.escape(str(p["judul"]))}</a></li>'
    urls = [f"{SITUS}/maker", f"{SITUS}/materi/"]
    for p in data:
        url = f"{SITUS}/materi/{quote(p['path'])}/"
        urls.append(url)
        judul, sub = str(p["judul"]).strip(), str(p["sub_judul"] or "").replace("*", "").strip()
        polos = " ".join(re.sub(r"[#*_>`]", "", p["content"]).split())
        deskripsi = (polos or sub or judul)[:155]  # isi dulu: sub judul sering hanya kredit
        gambar = [f"{SITUS}/posters/{quote(p['path'])}/{quote(g)}" for g in p["images"].split(", ")
                  if os.path.exists(os.path.join("posters", p["path"], g))]
        isi = f"<main><h1>{html.escape(judul)}</h1><p>{html.escape(sub)}</p>"
        isi += "".join(f'<img src="{g}" alt="{html.escape(judul)}" loading="lazy">' for g in gambar)
        isi += teks_html(p["content"])
        isi += f"<p>Kategori: {html.escape(p['kategori'])}<br>Topik: {html.escape(str(p['tags']))}</p></main>"
        lain = [q for q in data if q["kategori"] == p["kategori"] and q is not p][:5]
        if lain: isi += "<h2>Materi terkait</h2><ul>" + "".join(map(link, lain)) + "</ul>"
        tulis(os.path.join("materi", p["path"], "index.html"),
              halaman(url, f"{judul} | {NAMA_SITUS}", deskripsi, isi, gambar[0] if gambar else None))
    daftar = f"<h1>{NAMA_SITUS}</h1>"
    for k in sorted({p["kategori"] for p in data}):
        daftar += f"<h2>{html.escape(k)}</h2><ul>" + "".join(link(p) for p in data if p["kategori"] == k) + "</ul>"
    tulis("materi/index.html", halaman(f"{SITUS}/materi/", f"Materi Dakwah | {NAMA_SITUS}",
          "Kumpulan poster dan materi dakwah sunnah: tauhid, akidah, sholat, doa, dzikir, adab, dan lainnya.", daftar))
    tulis("./sitemap.xml", '<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n'
          + "".join(f"<url><loc>{html.escape(u)}</loc></url>\n" for u in urls) + "</urlset>\n")
    print(f"✅ Halaman Google dibuat: {len(data)} materi.")

def build_manifest():
    repo_root = os.getcwd()
    posters_dir = os.path.join(repo_root, "posters")
    manifest_path = os.path.join(repo_root, "manifest.json")

    if not os.path.exists(posters_dir): return

    posters_list = []
    kategori_set = set()

    for root, dirs, files in os.walk(posters_dir):
        if "poster.md" in files:
            md_path = os.path.join(root, "poster.md")
            try:
                with open(md_path, "r", encoding="utf-8") as f:
                    meta, content = parse_frontmatter(f.read())
            except Exception as e:
                # FIX: Tambahkan logging agar ketahuan jika ada file MD yang corrupt
                print(f"❌ Gagal baca MD di {md_path}: {e}")
                continue

            rel_path = os.path.relpath(root, posters_dir).replace("\\", "/")
            raw_kategori = meta.get("kategori", "Umum")
            kategori_baku = get_canonical_kategori(raw_kategori)
            kategori_set.add(kategori_baku)

            images = [f for f in files if re.match(r"^\d+\.(jpg|jpeg|png|webp)$", f, re.IGNORECASE)]
            images.sort(key=lambda x: int(re.match(r"^(\d+)", x).group(1)))

            has_pdf = "brosur.pdf" if "brosur.pdf" in files else None
            emoji_key = kategori_baku.lower().strip()
            emoji = KATEGORI_EMOJI_MAP.get(emoji_key, "📂")

            poster_item = {
                "judul": meta.get("judul", "Poster Dakwah"),
                "sub_judul": meta.get("sub_judul", ""),
                "kategori": kategori_baku,
                "kategori_emoji": emoji,
                "tags": clean_non_petik(meta.get("tags", "")),
                "images": ", ".join(images) if images else "1.jpg",
                "tidakpakepdf": "brosur.pdf",
                "pdf": has_pdf,
                "path": rel_path,
                "content": content
            }
            posters_list.append(poster_item)

    def sort_key_kategori(k):
        match = re.search(r"\((\d+)\)", k)
        if match: return (0, int(match.group(1)), k)
        return (1, 0, k)

    sorted_kategori = sorted(list(kategori_set), key=sort_key_kategori)
    manifest_data = {
        "kategori_list": sorted_kategori,
        "kategori_emoji": KATEGORI_EMOJI_MAP,
        "total_poster": len(posters_list),
        "posters": posters_list
    }

    with open(manifest_path, "w", encoding="utf-8") as f:
        json.dump(manifest_data, f, ensure_ascii=False, indent=2)

    print(f"✅ Manifest dibuat! Total: {len(posters_list)} poster.")
    build_seo(posters_list)

if __name__ == "__main__":
    extract_all_zips()
    repo_path = os.getcwd()
    fix_folder_sequences(os.path.join(repo_path, "posters"))
    build_manifest()
