package com.gsn.wisen.integration.ai;

import java.util.Map;
import com.gsn.wisen.integration.ai.AiApi.*;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;

/**
 * 내장 AI 엔진을 계약 그대로 노출한다 (/engine-api/...). 실제 엔진 서버와 응답을 나란히 비교하거나,
 * 엔진 서버 없이 화면·연동을 시험할 때 쓴다. wisen.engine.ai.base-url=http://localhost:8080/engine-api 로 두면 원격 경로도 시험된다.
 */
@RestController
@RequestMapping("/engine-api")
@Tag(name = "AI 엔진 계약 (내장 구현)", description = "현대이지웰 BMT Mock API 명세서 1차안과 같은 경로·필드")
public class EngineApiController {
    private final LocalAiEngine e;
    public EngineApiController(LocalAiEngine e) { this.e = e; }

    @Operation(summary = "TA: 상담유형 분류·키워드 (고객 발화마다)") @PostMapping("/ta/analyze") public TaResponse ta(@RequestBody TaRequest r) { return e.ta(r); }
    @Operation(summary = "Assist 지식 추천: 출처·처리 절차") @PostMapping("/assist/recommend") public RecommendResponse rec(@RequestBody RecommendRequest r) { return e.recommend(r); }
    @Operation(summary = "Assist 추천 답변 생성") @PostMapping("/assist/answer") public AnswerResponse ans(@RequestBody AnswerRequest r) { return e.answer(r); }
    @Operation(summary = "AI Summary: 문의·처리·결과 (통화 종료 후)") @PostMapping("/summary/consult") public SummaryResponse sum(@RequestBody SummaryRequest r) { return e.summary(r); }
    @Operation(summary = "AI QA 채점 (WiseN 추가, 통화 종료 후)", description = "평가기준(rubric.items)을 함께 보내 항목별 점수·사유·근거 발화 번호를 받는다. 개인정보·IPCC 항목은 WiseN 이 규칙으로 채점하므로 보내지 않는다.")
    @PostMapping("/qa/score") public QaScoreResponse qa(@RequestBody QaScoreRequest r) { return e.qaScore(r); }
    @Operation(summary = "KMS 검색") @PostMapping("/kms/search") public SearchResponse search(@RequestBody SearchRequest r) { return e.search(r); }
    @Operation(summary = "KMS 원문") @GetMapping("/kms/{kmsNo}") public KmsDoc kms(@PathVariable String kmsNo) {
        try { return e.kms(Integer.parseInt(kmsNo)); } catch (NumberFormatException x) { throw EngineError.invalid("kms_no는 숫자입니다", null); }
    }
    @Operation(summary = "KMS 색인에서 삭제") @DeleteMapping("/kms/{kmsNo}") public Map<String, Object> deleteKms(@PathVariable String kmsNo) { int n; try { n = Integer.parseInt(kmsNo); } catch (NumberFormatException x) { throw EngineError.invalid("kms_no는 숫자입니다", null); } e.kms(n); return Map.of("kms_no", n, "status", "deleted"); }
    @Operation(summary = "KMS 사전 처리 시작 (처리 절차·기준일·중복·상충)") @PostMapping("/kms/index") public ResponseEntity<IndexAccepted> index(@RequestBody(required = false) IndexRequest r) { return ResponseEntity.status(HttpStatus.ACCEPTED).body(e.index(r)); }
    @Operation(summary = "KMS 사전 처리 진행 확인") @GetMapping("/kms/index/{jobId}") public IndexJob job(@PathVariable String jobId) { return e.indexJob(jobId); }
    @Operation(summary = "상태 확인") @GetMapping("/health") public Health health() { return e.health(); }

    @ExceptionHandler(EngineError.class)
    public ResponseEntity<ErrorBody> err(EngineError x) { return ResponseEntity.status(x.http).body(new ErrorBody(new ErrorDetail(x.code, x.getMessage(), x.conversationId))); }

    @ExceptionHandler(org.springframework.http.converter.HttpMessageNotReadableException.class)
    public ResponseEntity<ErrorBody> bad(Exception x) { return ResponseEntity.status(422).body(new ErrorBody(new ErrorDetail("VALIDATION_ERROR", "요청 본문 형식이 잘못됐습니다", null))); }

    @ExceptionHandler(RuntimeException.class)
    public ResponseEntity<ErrorBody> internal(RuntimeException x) { return ResponseEntity.status(500).body(new ErrorBody(new ErrorDetail("INTERNAL_ERROR", "서버 내부 오류: " + x.getClass().getSimpleName(), null))); }
}
