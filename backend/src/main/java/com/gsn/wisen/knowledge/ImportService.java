package com.gsn.wisen.knowledge;

import com.gsn.wisen.common.ApiException;
import com.gsn.wisen.engine.Model.Doc;
import org.apache.poi.ss.usermodel.*;
import org.springframework.stereotype.Service;
import org.springframework.web.multipart.MultipartFile;

import java.io.BufferedReader;
import java.io.InputStreamReader;
import java.nio.charset.StandardCharsets;
import java.util.*;
import java.util.concurrent.ConcurrentHashMap;
import java.util.function.Predicate;
import java.util.regex.Pattern;

/**
 * KMS·상담유형 파일 반영 미리보기(데모 kmsFrom·typesFrom·diffK). xlsx, csv 를 읽는다.
 * 미리보기는 서버 메모리에 30분 보관하고, 확인하면 반영 후 재학습한다.
 */
@Service
public class ImportService {
    private final KnowledgeService ks;
    private final Map<String, Preview> previews = new ConcurrentHashMap<>();

    public ImportService(KnowledgeService ks) { this.ks = ks; }

    public record Item(Integer n, String t, String a, String c, String ch, String x, String l, String m, String s) {}
    public record Preview(String id, String kind, String fileName, List<Item> add, List<Item> chg, int same, long at) {}

    public Preview preview(String kind, MultipartFile file) throws Exception {
        List<List<String>> rows = read(file);
        Preview p = "types".equals(kind) ? diffTypes(file.getOriginalFilename(), rows) : diffKms(file.getOriginalFilename(), rows);
        previews.values().removeIf(x -> System.currentTimeMillis() - x.at() > 30 * 60_000);
        previews.put(p.id(), p);
        return p;
    }

    public Map<String, Object> apply(String id, String actor) {
        Preview p = previews.remove(id);
        if (p == null) throw ApiException.notFound("미리보기");
        List<Item> all = new ArrayList<>(p.add()); all.addAll(p.chg());
        for (Item i : all) {
            if ("types".equals(p.kind())) ks.saveType(new KnowledgeService.TypeInput(i.c(), i.l(), i.m(), i.s()), actor);
            else ks.saveKms(new KnowledgeService.KmsInput(i.n(), i.t(), i.a(), i.c(), i.ch(), i.x(), null), actor);
        }
        return Map.of("applied", all.size(), "index", ks.reindex());
    }

    private static String nk(String s) { return s == null ? "" : s.replaceAll("\\s", "").toLowerCase(Locale.ROOT); }

    private Preview diffKms(String fname, List<List<String>> R) {
        int hi = -1, ti = -1, ai = -1, ni = -1, ci = -1, chi = -1, xi = -1;
        for (int i = 0; i < Math.min(R.size(), 20); i++) {
            List<String> h = R.get(i).stream().map(String::trim).toList();
            int t = find(h, c -> Pattern.compile("질문|제목|^t$|^title$", Pattern.CASE_INSENSITIVE).matcher(c).find(), -1);
            int a = find(h, c -> Pattern.compile("답변|^a$|^answer$|^내용$", Pattern.CASE_INSENSITIVE).matcher(c).find(), t);
            if (t < 0 || a < 0) continue;
            hi = i; ti = t; ai = a;
            ni = find(h, c -> c.matches("(?i)^(no|n|번호)$"), -1);
            ci = find(h, c -> c.matches("(?i)^(c|코드|유형코드|소분류코드|소분류 코드)$"), -1);
            chi = find(h, c -> Pattern.compile("채널|메뉴|카테고리|^ch$", Pattern.CASE_INSENSITIVE).matcher(c).find(), -1);
            xi = find(h, c -> c.matches("(?i)^(x|상충|메모|상충메모|상충 메모)$"), -1);
            break;
        }
        if (hi < 0) throw ApiException.bad("제목(질문)과 답변 열을 찾지 못했습니다");
        Map<String, Doc> byT = new HashMap<>(); Map<Integer, Doc> byN = new HashMap<>();
        for (Doc d : ks.docs()) { byT.put(nk(d.t()), d); byN.put(d.n(), d); }
        List<Item> add = new ArrayList<>(), chg = new ArrayList<>(); int same = 0;
        for (int i = hi + 1; i < R.size(); i++) {
            List<String> r = R.get(i); String t = get(r, ti).trim(), a = get(r, ai).trim();
            if (t.isEmpty() || a.isEmpty()) continue;
            Integer n = null; try { n = ni >= 0 && !get(r, ni).isBlank() ? (int) Double.parseDouble(get(r, ni)) : null; } catch (NumberFormatException ignored) {}
            Doc cur = n != null && byN.containsKey(n) ? byN.get(n) : byT.get(nk(t));
            String c = ci >= 0 ? get(r, ci).trim() : cur != null ? cur.c() : "";
            String ch = chi >= 0 ? get(r, chi).trim() : cur != null ? cur.ch() : "";
            String x = xi >= 0 ? get(r, xi).trim() : cur != null ? cur.x() : "";
            Item it = new Item(cur != null ? cur.n() : n, t, a, c, ch, x, null, null, null);
            if (cur == null) add.add(it);
            else if (!cur.t().equals(t) || !cur.a().equals(a) || !cur.c().equals(c) || !cur.ch().equals(ch) || !cur.x().equals(x)) chg.add(it);
            else same++;
        }
        return new Preview(UUID.randomUUID().toString(), "kms", fname, add, chg, same, System.currentTimeMillis());
    }

    private Preview diffTypes(String fname, List<List<String>> R) {
        int hi = -1, ci = -1, li = -1, mi = -1, si = -1;
        for (int i = 0; i < Math.min(R.size(), 20); i++) {
            List<String> h = R.get(i).stream().map(String::trim).toList();
            int c = find(h, x -> x.matches("(?i)^(c|코드|소분류코드|소분류 코드)$"), -1);
            if (c < 0) continue;
            hi = i; ci = c; li = find(h, x -> x.matches("(?i)^(l|대분류)$"), -1); mi = find(h, x -> x.matches("(?i)^(m|중분류)$"), -1); si = find(h, x -> x.matches("(?i)^(s|소분류)$"), -1);
            break;
        }
        if (hi < 0) throw ApiException.bad("소분류 코드 열을 찾지 못했습니다");
        Map<String, Map<String, Object>> cur = new HashMap<>(); for (var t : ks.typeRows()) cur.put((String) t.get("code"), t);
        List<Item> add = new ArrayList<>(), chg = new ArrayList<>(); int same = 0; Set<String> seen = new HashSet<>();
        for (int i = hi + 1; i < R.size(); i++) {
            List<String> r = R.get(i); String c = get(r, ci).trim(); if (c.isEmpty() || !seen.add(c)) continue;
            Item it = new Item(null, null, null, c, null, null, get(r, li).trim(), get(r, mi).trim(), get(r, si).trim());
            var o = cur.get(c);
            if (o == null) add.add(it);
            else if (!it.l().equals(o.get("large")) || !it.m().equals(o.get("middle")) || !it.s().equals(o.get("small"))) chg.add(it);
            else same++;
        }
        return new Preview(UUID.randomUUID().toString(), "types", fname, add, chg, same, System.currentTimeMillis());
    }

    private static int find(List<String> h, Predicate<String> p, int except) {
        for (int j = 0; j < h.size(); j++) if (j != except && p.test(h.get(j))) return j; return -1;
    }

    private static String get(List<String> r, int i) { return i >= 0 && i < r.size() && r.get(i) != null ? r.get(i) : ""; }

    private List<List<String>> read(MultipartFile f) throws Exception {
        String name = Optional.ofNullable(f.getOriginalFilename()).orElse("").toLowerCase(Locale.ROOT);
        if (name.endsWith(".csv") || name.endsWith(".tsv") || name.endsWith(".txt")) {
            List<List<String>> out = new ArrayList<>();
            try (BufferedReader br = new BufferedReader(new InputStreamReader(f.getInputStream(), StandardCharsets.UTF_8))) {
                String all = br.lines().reduce("", (a, b) -> a + b + "\n");
                if (all.startsWith("﻿")) all = all.substring(1);
                return parseCsv(all, name.endsWith(".tsv") ? '\t' : ',');
            }
        }
        if (!name.endsWith(".xlsx") && !name.endsWith(".xls")) throw ApiException.bad("xlsx, xls, csv 파일만 읽을 수 있습니다");
        List<List<String>> out = new ArrayList<>();
        DataFormatter fmt = new DataFormatter();
        try (Workbook wb = WorkbookFactory.create(f.getInputStream())) {
            for (Sheet sh : wb) for (Row row : sh) {
                List<String> r = new ArrayList<>();
                for (int c = 0; c < Math.max(0, row.getLastCellNum()); c++) { Cell cell = row.getCell(c); r.add(cell == null ? "" : fmt.formatCellValue(cell)); }
                out.add(r);
            }
        }
        return out;
    }

    /** 따옴표·줄바꿈을 지원하는 CSV 파서 (데모 parseCSV). */
    static List<List<String>> parseCsv(String s, char sep) {
        List<List<String>> rows = new ArrayList<>(); List<String> row = new ArrayList<>(); StringBuilder cell = new StringBuilder(); boolean q = false;
        for (int i = 0; i < s.length(); i++) {
            char ch = s.charAt(i);
            if (q) { if (ch == '"') { if (i + 1 < s.length() && s.charAt(i + 1) == '"') { cell.append('"'); i++; } else q = false; } else cell.append(ch); }
            else if (ch == '"') q = true;
            else if (ch == sep) { row.add(cell.toString()); cell.setLength(0); }
            else if (ch == '\n' || ch == '\r') { if (ch == '\r' && i + 1 < s.length() && s.charAt(i + 1) == '\n') i++; row.add(cell.toString()); cell.setLength(0); rows.add(row); row = new ArrayList<>(); }
            else cell.append(ch);
        }
        if (!cell.isEmpty() || !row.isEmpty()) { row.add(cell.toString()); rows.add(row); }
        return rows;
    }
}
