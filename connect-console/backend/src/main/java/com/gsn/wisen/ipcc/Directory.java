package com.gsn.wisen.ipcc;

import com.gsn.wisen.ipcc.Model.*;
import com.gsn.wisen.ipcc.Model.Queue;
import java.util.*;
import java.util.function.Function;
import java.util.stream.Collectors;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Component;

/** 센터·상담그룹·상담사 목록. 콜 인프라에 새 항목이 생기면 여기에 추가되고, 통계 항목과 필터에 바로 나타난다. */
@Component
public class Directory {
    private final JdbcTemplate db;
    private volatile Map<String, Center> centers = Map.of();
    private volatile Map<String, Queue> queues = Map.of();
    private volatile Map<String, Agent> agents = Map.of();

    public Directory(JdbcTemplate db) { this.db = db; reload(); }

    public Map<String, Center> centers() { return centers; }
    public Map<String, Queue> queues() { return queues; }
    public Map<String, Agent> agents() { return agents; }

    public synchronized void reload() {
        centers = index(db.query("select id,name from cc_center order by sort_no,name", (r, i) -> new Center(r.getString(1), r.getString(2))), Center::id);
        queues = index(db.query("select id,name,center_id,dnis,sl_target from cc_queue where active order by sort_no,name",
            (r, i) -> new Queue(r.getString(1), r.getString(2), r.getString(3), r.getString(4), r.getDouble(5))), Queue::id);
        agents = index(db.query("select id,name,center_id,team from cc_agent where active order by sort_no,name",
            (r, i) -> new Agent(r.getString(1), r.getString(2), r.getString(3), r.getString(4))), Agent::id);
    }
    boolean known(String table, String id) { return db.queryForObject("select count(*) from " + table + " where id=?", Integer.class, id) > 0; }
    private static <T> Map<String, T> index(List<T> l, Function<T, String> id) { return l.stream().collect(Collectors.toMap(id, x -> x, (a, b) -> a, LinkedHashMap::new)); }

    /** 이름이 바뀐 것은 고치고 없던 것은 넣는다. 사라진 것은 과거 통계를 위해 지우지 않는다. 새로 생긴 이름을 돌려준다 */
    public synchronized List<String> merge(List<Center> cs, List<Queue> qs, List<Agent> as) {
        List<String> added = new ArrayList<>(); int n = 0;
        for (Center c : cs) if (db.update("update cc_center set name=? where id=?", c.name(), c.id()) == 0) db.update("insert into cc_center(id,name,sort_no) values(?,?,?)", c.id(), c.name(), n++);
        n = queues.size();
        for (Queue q : qs) if (db.update("update cc_queue set name=?, center_id=coalesce(?,center_id), dnis=coalesce(?,dnis), active=true where id=?", q.name(), q.centerId(), q.dnis(), q.id()) == 0) {
            db.update("insert into cc_queue(id,name,center_id,dnis,sl_target,sort_no,first_seen) values(?,?,?,?,?,?,current_timestamp)", q.id(), q.name(), q.centerId(), q.dnis(), q.slTarget(), n++); added.add("상담그룹 " + q.name()); }
        n = agents.size();
        for (Agent a : as) if (db.update("update cc_agent set name=?, center_id=coalesce(?,center_id), team=coalesce(?,team), active=true where id=?", a.name(), a.centerId(), a.team(), a.id()) == 0) {
            db.update("insert into cc_agent(id,name,center_id,team,sort_no,first_seen) values(?,?,?,?,?,current_timestamp)", a.id(), a.name(), a.centerId(), a.team(), n++); added.add("상담사 " + a.name()); }
        reload();
        return added;
    }
}
