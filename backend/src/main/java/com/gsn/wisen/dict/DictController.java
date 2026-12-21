package com.gsn.wisen.dict;

import com.gsn.wisen.account.Accounts;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;
import org.springframework.http.ContentDisposition;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;

import java.nio.charset.StandardCharsets;
import java.util.List;
import java.util.Map;

/** 키워드 관리(통합 어드민 > 지식 관리)와 개인정보 마스킹 규칙(통합 어드민 > 시스템). */
@Tag(name = "키워드·마스킹")
@RestController
@RequestMapping("/api/v1")
public class DictController {
    private final KeywordService kw; private final MaskService mask; private final Accounts acc;
    public DictController(KeywordService kw, MaskService mask, Accounts acc) { this.kw = kw; this.mask = mask; this.acc = acc; }

    // ----- 키워드 -----
    @Operation(summary = "키워드 목록 (kind: term 업무용어 · stop 자동 추출 제외어)", description = "권한: km")
    @GetMapping("/keywords")
    public List<KeywordEntity> keywords() { acc.require("km"); return kw.list(); }

    @Operation(summary = "키워드 추가", description = "권한: km. 저장하면 재색인하고 다음 발화부터 대화록 밑줄·TA 키워드에 반영")
    @PostMapping("/keywords")
    public KeywordEntity addKeyword(@RequestBody KeywordEntity in) { return kw.save(null, in, acc.require("km").id()); }

    public record BulkInput(String kind, String words, String category) {}

    @Operation(summary = "키워드 여러 개 추가 (쉼표·줄바꿈 구분, 이미 있는 것은 건너뜀)", description = "권한: km")
    @PostMapping("/keywords:bulk")
    public Map<String, Object> addMany(@RequestBody BulkInput in) { return kw.addMany(in.kind(), in.words(), in.category(), acc.require("km").id()); }

    @Operation(summary = "키워드 수정", description = "권한: km")
    @PutMapping("/keywords/{id}")
    public KeywordEntity saveKeyword(@PathVariable int id, @RequestBody KeywordEntity in) { return kw.save(id, in, acc.require("km").id()); }

    @Operation(summary = "키워드 삭제", description = "권한: km")
    @DeleteMapping("/keywords/{id}")
    public void deleteKeyword(@PathVariable int id) { kw.delete(id, acc.require("km").id()); }

    @Operation(summary = "지금 적용 중인 업무용어 (출처: type 상담유형 · kms KMS 말머리 · user 등록)와 제외어로 빠진 자동 후보", description = "권한: 로그인")
    @GetMapping("/keywords/effective")
    public Map<String, Object> effective() { return kw.effective(); }

    @Operation(summary = "STT 커스텀 어휘 (Amazon Connect·Contact Lens 형식 Phrase·IPA·SoundsLike·DisplayAs)", description = "권한: km. download=true 면 txt 파일로 받음. 한국어 Phrase 는 한글·영문·하이픈·마침표만, 파일 50KB 이하")
    @GetMapping("/keywords/stt-vocabulary")
    public ResponseEntity<?> vocabulary(@RequestParam(defaultValue = "false") boolean download) {
        acc.require("km");
        Map<String, Object> v = kw.vocabulary();
        if (!download) return ResponseEntity.ok(v);
        return ResponseEntity.ok().header(HttpHeaders.CONTENT_DISPOSITION, ContentDisposition.attachment().filename("wisen_ko-KR_custom_vocabulary.txt").build().toString())
                .contentType(new MediaType("text", "plain", StandardCharsets.UTF_8)).body((String) v.get("text"));
    }

    // ----- 마스킹 -----
    @Operation(summary = "개인정보 마스킹 규칙 목록 (적용 순서대로)", description = "권한: 로그인")
    @GetMapping("/admin/mask-rules")
    public List<MaskRuleEntity> maskRules() { return mask.list(); }

    @Operation(summary = "마스킹 규칙 추가", description = "권한: sys. 정규식·마스킹 형식을 검사하고 예시 문장이 실제로 마스킹되는지 확인한 뒤 저장, 바로 적용")
    @PostMapping("/admin/mask-rules")
    public MaskRuleEntity addMask(@RequestBody MaskRuleEntity in) { return mask.save(null, in, acc.require("sys").id()); }

    @Operation(summary = "마스킹 규칙 수정", description = "권한: sys")
    @PutMapping("/admin/mask-rules/{id}")
    public MaskRuleEntity saveMask(@PathVariable int id, @RequestBody MaskRuleEntity in) { return mask.save(id, in, acc.require("sys").id()); }

    @Operation(summary = "마스킹 규칙 삭제", description = "권한: sys")
    @DeleteMapping("/admin/mask-rules/{id}")
    public void deleteMask(@PathVariable int id) { mask.delete(id, acc.require("sys").id()); }

    public record MaskTestInput(String text, MaskRuleEntity rule) {}

    @Operation(summary = "마스킹 시험: 문장을 넣으면 마스킹 결과·규칙별 건수 (rule 을 주면 저장 전 규칙 하나만)", description = "권한: 로그인")
    @PostMapping("/admin/mask-rules/test")
    public Map<String, Object> testMask(@RequestBody MaskTestInput in) { return mask.test(in.text(), in.rule()); }
}
