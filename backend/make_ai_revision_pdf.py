from pathlib import Path

from reportlab.lib import colors
from reportlab.lib.enums import TA_CENTER
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import ParagraphStyle, getSampleStyleSheet
from reportlab.lib.units import mm
from reportlab.platypus import (
    BaseDocTemplate, Frame, PageTemplate, Paragraph, Spacer, Table, TableStyle,
    PageBreak, KeepTogether, HRFlowable, Flowable
)
from reportlab.graphics.shapes import Drawing, Rect, String, Line, Circle, Polygon

OUT = Path(r"D:\internship-projects backend\output\pdf\AI_Sem_Answers_5_Point_Study_Guide.pdf")
OUT.parent.mkdir(parents=True, exist_ok=True)

NAVY = colors.HexColor("#183B5B")
BLUE = colors.HexColor("#247BA0")
LIGHT = colors.HexColor("#EAF2F8")
PALE = colors.HexColor("#F6F9FC")
GOLD = colors.HexColor("#F2C14E")
GREEN = colors.HexColor("#5AA469")
RED = colors.HexColor("#D95D5D")
INK = colors.HexColor("#17212B")
GREY = colors.HexColor("#657786")

styles = getSampleStyleSheet()
styles.add(ParagraphStyle(name="CoverTitle", parent=styles["Title"], fontName="Helvetica-Bold", fontSize=25, leading=29, textColor=NAVY, alignment=TA_CENTER, spaceAfter=10))
styles.add(ParagraphStyle(name="CoverSub", parent=styles["Normal"], fontName="Helvetica", fontSize=11, leading=16, textColor=GREY, alignment=TA_CENTER))
styles.add(ParagraphStyle(name="Part", parent=styles["Heading1"], fontName="Helvetica-Bold", fontSize=16, leading=19, textColor=colors.white, backColor=NAVY, borderPadding=(7, 9, 7, 9), spaceBefore=4, spaceAfter=10))
styles.add(ParagraphStyle(name="Question", parent=styles["Heading2"], fontName="Helvetica-Bold", fontSize=11.2, leading=14, textColor=NAVY, spaceBefore=7, spaceAfter=4, keepWithNext=True))
styles.add(ParagraphStyle(name="Bullet5", parent=styles["BodyText"], fontName="Helvetica", fontSize=9.1, leading=12, leftIndent=12, firstLineIndent=-7, textColor=INK, spaceAfter=2))
styles.add(ParagraphStyle(name="Small", parent=styles["BodyText"], fontName="Helvetica", fontSize=8.2, leading=10.5, textColor=GREY))
styles.add(ParagraphStyle(name="TableHead", parent=styles["BodyText"], fontName="Helvetica-Bold", fontSize=8.2, leading=10, textColor=colors.white, alignment=TA_CENTER))
styles.add(ParagraphStyle(name="TableCell", parent=styles["BodyText"], fontName="Helvetica", fontSize=7.9, leading=9.6, textColor=INK))
styles.add(ParagraphStyle(name="Callout", parent=styles["BodyText"], fontName="Helvetica-Bold", fontSize=9.2, leading=12, textColor=NAVY, backColor=LIGHT, borderPadding=6, spaceBefore=4, spaceAfter=6))


class NumberedDocTemplate(BaseDocTemplate):
    def __init__(self, filename):
        super().__init__(filename, pagesize=A4, rightMargin=16*mm, leftMargin=16*mm, topMargin=18*mm, bottomMargin=16*mm, title="AI Semester Answers - Five Point Study Guide", author="OpenAI Codex")
        frame = Frame(self.leftMargin, self.bottomMargin, self.width, self.height, id="body")
        self.addPageTemplates(PageTemplate(id="main", frames=frame, onPage=self.decorate))

    def decorate(self, canvas, doc):
        canvas.saveState()
        if doc.page > 1:
            canvas.setStrokeColor(colors.HexColor("#C7D5E0"))
            canvas.line(16*mm, A4[1]-12*mm, A4[0]-16*mm, A4[1]-12*mm)
            canvas.setFont("Helvetica", 7.5)
            canvas.setFillColor(GREY)
            canvas.drawString(16*mm, A4[1]-9.5*mm, "AI SEMESTER REVISION GUIDE")
            canvas.drawRightString(A4[0]-16*mm, 9*mm, f"Page {doc.page}")
        canvas.restoreState()


def P(text, style="TableCell"):
    return Paragraph(text, styles[style])


def bullets(items):
    assert len(items) == 5, items
    return [Paragraph(f"<b>{i}.</b> {item}", styles["Bullet5"]) for i, item in enumerate(items, 1)]


def comparison(headers, rows, widths=None):
    data = [[P(h, "TableHead") for h in headers]] + [[P(str(c)) for c in row] for row in rows]
    t = Table(data, colWidths=widths, repeatRows=1, hAlign="LEFT")
    t.setStyle(TableStyle([
        ("BACKGROUND", (0,0), (-1,0), NAVY), ("GRID", (0,0), (-1,-1), 0.45, colors.HexColor("#91A4B3")),
        ("VALIGN", (0,0), (-1,-1), "TOP"), ("LEFTPADDING", (0,0), (-1,-1), 5), ("RIGHTPADDING", (0,0), (-1,-1), 5),
        ("TOPPADDING", (0,0), (-1,-1), 4), ("BOTTOMPADDING", (0,0), (-1,-1), 4),
        ("BACKGROUND", (0,1), (-1,-1), colors.white), ("ROWBACKGROUNDS", (0,1), (-1,-1), [colors.white, PALE]),
    ]))
    return t


class MiniDiagram(Flowable):
    def __init__(self, kind, width=155*mm, height=31*mm):
        super().__init__(); self.kind=kind; self.width=width; self.height=height
    def wrap(self, aw, ah): return min(self.width, aw), self.height
    def draw(self):
        c=self.canv; w=self._availWidth if hasattr(self,"_availWidth") else self.width; h=self.height
        c.saveState(); c.setLineWidth(1); c.setStrokeColor(NAVY); c.setFillColor(PALE)
        def box(x,y,bw,bh,label,fill=LIGHT):
            c.setFillColor(fill); c.roundRect(x,y,bw,bh,3,fill=1,stroke=1); c.setFillColor(INK); c.setFont("Helvetica-Bold",7.5)
            for j,line in enumerate(label.split("\n")): c.drawCentredString(x+bw/2,y+bh/2+3-j*8,line)
        def arrow(x1,y1,x2,y2):
            c.setStrokeColor(NAVY); c.line(x1,y1,x2,y2); a=3
            if abs(x2-x1)>=abs(y2-y1):
                s=1 if x2>x1 else -1; c.line(x2,y2,x2-s*a,y2+a); c.line(x2,y2,x2-s*a,y2-a)
            else:
                s=1 if y2>y1 else -1; c.line(x2,y2,x2-a,y2-s*a); c.line(x2,y2,x2+a,y2-s*a)
        if self.kind=="turing":
            box(8,20,60,22,"Human",colors.HexColor("#DDEFD9")); box(8,0,60,22,"Machine",colors.HexColor("#FFF0C9")); box(112,10,70,26,"Judge\n(text only)"); arrow(68,31,112,24); arrow(68,11,112,20); c.setFont("Helvetica-Oblique",7); c.drawString(195,17,"If indistinguishable: pass")
        elif self.kind=="agent":
            box(6,8,58,24,"Sensors",colors.HexColor("#DDEFD9")); box(89,4,75,32,"Agent\nperceive-decide"); box(189,8,58,24,"Actuators",colors.HexColor("#FFF0C9")); arrow(64,20,89,20); arrow(164,20,189,20); arrow(247,20,275,20); c.setFont("Helvetica-Bold",7); c.drawString(278,17,"Environment"); arrow(275,8,36,8)
        elif self.kind=="search":
            box(3,8,45,24,"Start"); box(68,8,45,24,"OPEN"); box(133,8,45,24,"Expand"); box(198,8,45,24,"Goal?"); box(263,8,40,24,"Stop",colors.HexColor("#DDEFD9"));
            for x in [(48,20,68,20),(113,20,133,20),(178,20,198,20),(243,20,263,20)]: arrow(*x)
        elif self.kind=="learning":
            box(5,8,67,25,"Performance"); box(93,8,58,25,"Critic",colors.HexColor("#FFF0C9")); box(172,8,67,25,"Learning"); box(260,8,61,25,"Problem\ngenerator");
            arrow(72,20,93,20); arrow(151,20,172,20); arrow(239,20,260,20)
        elif self.kind=="neuron":
            c.setFont("Helvetica-Bold",8); c.setFillColor(INK); c.drawString(3,27,"x1"); c.drawString(3,10,"x2"); arrow(20,29,88,21); arrow(20,12,88,20); c.circle(105,20,17,fill=1,stroke=1); c.drawCentredString(105,18,"sum"); arrow(122,20,180,20); box(180,8,55,24,"Step f(.)",colors.HexColor("#FFF0C9")); arrow(235,20,285,20); c.drawString(290,17,"0 or 1")
        elif self.kind=="queens":
            s=19; ox=100; oy=0
            for r in range(4):
                for col in range(4):
                    c.setFillColor(colors.white if (r+col)%2==0 else colors.HexColor("#BFD3E2")); c.rect(ox+col*s,oy+(3-r)*s,s,s,fill=1,stroke=1)
            for r,col in enumerate([1,3,0,2]):
                c.setFillColor(RED); c.setFont("Helvetica-Bold",13); c.drawCentredString(ox+col*s+s/2,oy+(3-r)*s+5,"Q")
            c.setFillColor(INK); c.setFont("Helvetica-Bold",8); c.drawString(190,34,"Rows 1-4 -> columns 2,4,1,3")
        elif self.kind=="tree":
            pts={"A":(150,70),"B":(85,42),"C":(215,42),"D":(55,12),"E":(110,12),"G":(215,12)}
            for a,b in [("A","B"),("A","C"),("B","D"),("B","E"),("C","G")]: c.line(*pts[a],*pts[b])
            for n,(x,y) in pts.items(): c.setFillColor(colors.HexColor("#DDEFD9") if n=="G" else LIGHT); c.circle(x,y,10,fill=1,stroke=1); c.setFillColor(INK); c.setFont("Helvetica-Bold",8); c.drawCentredString(x,y-3,n)
            c.setFont("Helvetica",7); c.drawString(4,32,"BFS: level by level"); c.drawString(4,18,"DFS: deepest branch first")
        elif self.kind=="hill":
            c.setStrokeColor(NAVY); c.setLineWidth(2); c.bezier(5,5,55,60,85,18,125,36); c.bezier(125,36,180,72,205,10,320,48); c.setFillColor(RED); c.circle(88,26,3,fill=1,stroke=0); c.setFillColor(INK); c.setFont("Helvetica",7); c.drawString(65,8,"local maximum"); c.drawString(220,8,"global maximum"); c.drawString(145,25,"plateau / ridge")
        elif self.kind=="map":
            nodes={"WA":(30,20),"NT":(90,40),"SA":(95,12),"Q":(160,40),"NSW":(190,15),"V":(150,2),"T":(270,8)}
            edges=[("WA","NT"),("WA","SA"),("NT","SA"),("NT","Q"),("SA","Q"),("SA","NSW"),("SA","V"),("Q","NSW"),("NSW","V")]
            for a,b in edges: c.line(*nodes[a],*nodes[b])
            for n,(x,y) in nodes.items(): c.setFillColor(colors.HexColor("#FFF0C9") if n=="SA" else LIGHT); c.circle(x,y,10,fill=1,stroke=1); c.setFillColor(INK); c.setFont("Helvetica-Bold",7); c.drawCentredString(x,y-2,n)
        elif self.kind=="ga":
            labs=["Population","Fitness","Selection","Crossover","Mutation","Best"]
            xs=[2,55,108,161,214,267]
            for i,(x,l) in enumerate(zip(xs,labs)): box(x,8,46,24,l,colors.HexColor("#DDEFD9") if i in (1,5) else LIGHT)
            for i in range(5): arrow(xs[i]+46,20,xs[i+1],20)
        elif self.kind=="bayes":
            c.setFont("Helvetica-Bold",9); c.setFillColor(NAVY); c.drawString(5,29,"Prior"); arrow(39,31,83,31); box(83,19,70,24,"Evidence",colors.HexColor("#FFF0C9")); arrow(153,31,200,31); box(200,19,85,24,"Posterior",colors.HexColor("#DDEFD9")); c.setFont("Helvetica",8); c.setFillColor(INK); c.drawString(82,4,"P(H|E) = P(E|H) x P(H) / P(E)")
        else:
            box(15,8,75,25,"Input"); box(120,8,75,25,"Process"); box(225,8,75,25,"Output"); arrow(90,20,120,20); arrow(195,20,225,20)
        c.restoreState()


Q = [
(25,"What is AI? Explain the Turing test",[
"Artificial Intelligence makes machines perform tasks that normally need human intelligence.",
"AI systems can learn, reason, solve problems, perceive patterns, and understand language.",
"Alan Turing proposed the imitation game, now called the Turing test, in 1950.",
"A judge communicates by text with one hidden human and one hidden machine.",
"The machine passes when the judge cannot reliably distinguish it from the human."],"turing",None),
(26,"Intelligent agent and examples",[
"An intelligent agent perceives its environment and acts to achieve a goal.",
"Sensors collect percepts, such as camera images, sound, temperature, or keyboard input.",
"The agent program chooses an action from the current percepts and stored knowledge.",
"Actuators affect the environment through movement, messages, controls, or decisions.",
"Examples include robot vacuums, self-driving cars, chess programs, and smart assistants."],"agent",None),
(27,"State-space search and its algorithm",[
"A state space contains every valid situation that a problem can reach.",
"Operators or actions connect one state to another and create possible paths.",
"Search begins by placing the initial state in an OPEN or frontier list.",
"The algorithm repeatedly selects a node, tests the goal, and adds valid successors.",
"It returns a start-to-goal path, or failure when the frontier becomes empty."],"search",None),
(28,"Types of agent environments",[
"An environment is fully observable when all relevant information is available; otherwise it is partial.",
"It is deterministic when an action has a fixed result, and stochastic when results are uncertain.",
"It is episodic when steps are independent, and sequential when earlier actions affect later choices.",
"It is static when unchanged during reasoning, and dynamic when it changes meanwhile.",
"It may be discrete or continuous, and may contain a single agent or multiple agents."],None,None),
(29,"Bayesian Belief Network and joint probability",[
"A Bayesian Belief Network is a directed acyclic graph of random variables.",
"Each arrow represents a direct probabilistic dependency between two variables.",
"Every node stores a conditional probability table based on its parent nodes.",
"The joint probability is the product of each node probability conditioned on its parents.",
"For the given DAG: P(A,B,C,D) = P(A) x P(B|A) x P(D|A) x P(C|B,D)."],"bayes",None),
(30,"Inference in First-Order Logic and resolution",[
"Inference derives a new logical conclusion from facts and rules already known.",
"Modus ponens concludes q when both p and the implication p -> q are true.",
"Resolution first converts statements into clause form or conjunctive normal form.",
"The negated goal is added, and clauses with complementary literals are combined.",
"Deriving the empty clause proves that the original goal follows by contradiction."],None,None),
(31,"Components of a learning system",[
"The performance element selects actions and carries out the task.",
"The critic evaluates results and provides feedback about performance quality.",
"The learning element uses feedback to improve knowledge or decision rules.",
"The problem generator proposes exploratory actions that may produce useful experience.",
"Together, the four components create an observe-act-evaluate-improve learning cycle."],"learning",None),
(32,"Supervised learning vs unsupervised learning",[
"Supervised learning uses labelled examples, while unsupervised learning uses unlabelled data.",
"Supervised models predict known targets, while unsupervised models discover hidden structure.",
"A teacher or error signal guides supervised training; unsupervised training has no target feedback.",
"Classification and regression are supervised; clustering and association are unsupervised.",
"Spam detection is supervised, whereas customer grouping with k-means is unsupervised."],None,(["Basis","Supervised learning","Unsupervised learning"],[
["Training data","Labelled inputs with correct outputs","Unlabelled inputs only"],["Main goal","Predict a class or value","Discover groups or patterns"],["Feedback","Uses target error or teacher feedback","Has no target answer"],["Common tasks","Classification and regression","Clustering and association"],["Example","Spam detection","K-means customer grouping"]])),
(33,"Perceptron",[
"A perceptron is the simplest feed-forward artificial neural unit.",
"It receives several numeric inputs and assigns a weight to each input.",
"It computes a weighted sum and normally adds an adjustable bias.",
"A step activation converts the total into a binary output of 0 or 1.",
"Training changes weights whenever the predicted class differs from the correct class."],"neuron",None),
(34,"Artificial neuron vs biological neuron",[
"Both systems receive signals, combine information, and produce an output.",
"A biological neuron uses dendrites and an axon; an artificial neuron uses inputs and weights.",
"Biological signalling is slower per unit, while electronic computation is much faster.",
"Brains contain about 10^11 neurons; artificial networks generally contain far fewer units.",
"Biological neurons adapt and self-repair naturally, while artificial neurons require training."],None,(["Basis","Biological neuron","Artificial neuron"],[
["Input","Dendrites receive electrochemical signals","Numeric features enter through weighted links"],["Processing","Cell body integrates signals","Weighted sum plus activation"],["Speed","Slow individual signals","Fast electronic operations"],["Scale","About 10^11 neurons in a brain","Usually far fewer computational units"],["Learning","Adapts biologically and can self-repair","Updates weights using training data"]])),
(35,"Agent faculties",[
"Perception allows the agent to sense relevant changes in its environment.",
"Knowledge stores facts, rules, models, and earlier experience for later use.",
"Reasoning compares alternatives and selects an action that supports the goal.",
"Action uses actuators or outputs to change the external environment.",
"Learning improves perception, knowledge, and decision quality over time."],"agent",None),
(36,"N-Queens problem and 4-Queens solution",[
"The N-Queens problem places N queens on an N x N chessboard.",
"No two queens may share the same row, column, or diagonal.",
"Backtracking places one queen per row and checks constraints after every placement.",
"When no safe column remains, the algorithm returns to move an earlier queen.",
"One 4-Queens solution uses columns 2, 4, 1, and 3 for rows 1 to 4."],"queens",None),
(37,"Blind search, its types, and BFS algorithm",[
"Blind or uninformed search uses no estimate of how close a state is to the goal.",
"Its types include BFS, DFS, uniform-cost, depth-limited, iterative-deepening, and bidirectional search.",
"BFS stores the start node in a first-in-first-out queue.",
"It repeatedly removes the front node, checks the goal, and enqueues unvisited children.",
"BFS is complete and finds a shortest unweighted path, but it can use much memory."],"tree",None),
(38,"Evaluation factors of a search algorithm",[
"Completeness asks whether the method always finds a solution when one exists.",
"Optimality asks whether the returned solution has the lowest path cost.",
"Time complexity measures how many nodes are generated or expanded.",
"Space complexity measures the maximum memory needed during the search.",
"A practical evaluation also considers branching factor, solution depth, and path cost."],None,None),
(39,"What AI can and cannot do",[
"AI can classify images, recognize speech, translate text, and recommend content.",
"It can search large spaces, optimize decisions, play games, and assist diagnosis.",
"Current AI usually performs best within the task and data distribution used for training.",
"It lacks reliable human-level common sense, consciousness, feelings, and broad understanding.",
"AI outputs can be biased or wrong, so important decisions require human oversight."],None,None),
(40,"How a machine acquires intelligence and intelligent behaviours",[
"A machine acquires patterns by learning from data, examples, and interaction.",
"It stores useful representations or rules and updates them using feedback.",
"Reasoning combines stored knowledge with present evidence to reach conclusions.",
"Intelligent behaviour includes perception, learning, planning, language, and problem solving.",
"Repeated evaluation and correction gradually improve performance on the target task."],"learning",None),
(41,"Types of AI",[
"Narrow AI performs one limited task and is the form used in present-day applications.",
"General AI would learn and reason across domains at a human level, but it does not yet exist.",
"Super AI would exceed human intelligence in most domains and remains theoretical.",
"Reactive machines respond only to current input and keep no useful memory.",
"More advanced functional types include limited-memory, theory-of-mind, and self-aware AI."],None,None),
(42,"BFS and DFS on the given tree (goal G)",[
"BFS visits nodes level by level using a queue.",
"For the given tree, BFS order is A, B, C, D, E, D, G.",
"The BFS solution path to the goal is A -> C -> G.",
"DFS follows one branch deeply before backtracking to another branch.",
"For the given tree, DFS order/path is A -> B -> D -> C -> G."],"tree",(["Method","Data structure","Visit style","Given order","Goal path"],[
["BFS","Queue","Level by level","A, B, C, D, E, D, G","A -> C -> G"],["DFS","Stack / recursion","Deep branch first","A, B, D, C, G","A -> B -> D -> C -> G"]])),
(43,"Limitation of uninformed search",[
"Uninformed search has no heuristic estimate that points toward the goal.",
"It may expand many states that are irrelevant to the final solution.",
"The number of generated nodes often grows exponentially with solution depth.",
"BFS may exhaust memory, while DFS may waste time down an unhelpful branch.",
"Large or continuous state spaces therefore require heuristics or problem-specific knowledge."],None,None),
(44,"Informed or heuristic search",[
"Informed search uses extra knowledge to estimate which state is most promising.",
"A heuristic function assigns an estimated remaining cost or distance to each node.",
"The algorithm expands the best-looking frontier node instead of searching blindly.",
"Good heuristics reduce unnecessary expansions and can greatly speed up a search.",
"Examples include greedy best-first search, A* search, and hill climbing."],"search",None),
(45,"Heuristic function",[
"A heuristic h(n) estimates the cost from node n to a goal state.",
"A smaller h(n) normally indicates that the node appears closer to the goal.",
"Straight-line distance is a common heuristic for route-finding problems.",
"Misplaced tiles or Manhattan distance are common heuristics for the 8-puzzle.",
"An admissible heuristic never overestimates the true remaining cost."],None,None),
(46,"Best-first search expansion order",[
"Best-first search ranks frontier nodes according to an evaluation value.",
"Greedy best-first search chooses the node with the lowest heuristic h(n).",
"When heuristic labels are absent, straight-line distance to G can be used as an assumption.",
"With that assumption, the expansion order is S, E, F, G.",
"The resulting route is S -> E -> F -> G."],"search",None),
(47,"Greedy best-first search",[
"Greedy best-first search expands the node that appears closest to the goal.",
"Its evaluation function uses only the heuristic: f(n) = h(n).",
"It can reach a goal quickly when the heuristic gives good guidance.",
"It is not generally optimal because it ignores the path cost already paid.",
"It may revisit states, loop, or be misled by an inaccurate heuristic."],None,None),
(48,"Hill climbing and its drawbacks",[
"Hill climbing repeatedly moves from the current state to its best neighbouring state.",
"It stops when no neighbour improves the evaluation value.",
"A local maximum can trap the search on a peak below the global optimum.",
"A plateau gives many equal-value moves and no clear direction.",
"A ridge may require sideways or temporary downhill moves that basic hill climbing rejects."],"hill",None),
(49,"Bayes theorem - cancer-test problem",[
"Use P(C)=0.01, P(+|C)=0.90, P(+|not C)=0.08, and P(not C)=0.99.",
"Bayes theorem gives P(C|+) = P(+|C)P(C) / P(+).",
"The total positive probability is 0.90 x 0.01 + 0.08 x 0.99 = 0.0882.",
"Therefore P(C|+) = 0.009 / 0.0882 = 0.10204.",
"The probability of cancer after a positive result is about 10.2 percent."],"bayes",None),
(50,"Constraint Satisfaction Problem and components",[
"A CSP assigns values to variables while satisfying every stated constraint.",
"Variables represent the unknown items that must receive values.",
"Each variable has a domain containing its allowed values.",
"Constraints specify which value combinations are permitted or forbidden.",
"Map colouring, Sudoku, timetabling, and N-Queens are standard CSP examples."],None,None),
(51,"Constraint graph of the Australia map",[
"Every Australian region is represented by one node in the constraint graph.",
"An edge joins two nodes exactly when the regions share a land border.",
"The edges are WA-NT, WA-SA, NT-SA, NT-Q, SA-Q, SA-NSW, SA-V, Q-NSW, and NSW-V.",
"South Australia has the highest degree because it borders five other regions.",
"Tasmania is isolated in this simplified map because it shares no land border."],"map",None),
(52,"Colour the Australia map using CSP",[
"The variables are WA, NT, SA, Q, NSW, V, and T.",
"Each domain is {Red, Green, Blue}, and adjacent regions must have different colours.",
"Choose SA=Blue, then assign WA=Red and NT=Green.",
"A valid continuation is Q=Red, NSW=Green, and V=Red.",
"Tasmania has no graph neighbour, so it may use any of the three colours."],"map",None),
(53,"Connectives of propositional logic",[
"NOT (~p) reverses the truth value of proposition p.",
"AND (p ^ q) is true only when both p and q are true.",
"OR (p v q) is true when at least one of p and q is true.",
"IMPLIES (p -> q) is false only when p is true and q is false.",
"IFF (p <-> q) is true when p and q have the same truth value."],None,(["Connective","Form","When true"],[
["NOT","~p","p is false"],["AND","p ^ q","Both p and q are true"],["OR","p v q","At least one is true"],["IMPLIES","p -> q","All cases except p=true, q=false"],["IFF","p <-> q","p and q have the same truth value"]])),
(54,"Limitation of propositional logic and meaning of FOL",[
"Propositional logic treats complete statements as indivisible true-or-false symbols.",
"It cannot directly represent objects, properties, relations, or variable-based rules.",
"It also lacks quantifiers for expressing all objects or the existence of some object.",
"First-Order Logic adds constants, variables, functions, predicates, and quantifiers.",
"FOL can compactly express rules such as: for all x, Bird(x) -> Flies(x)."],None,None),
(55,"Well-formed formula and conversions",[
"A well-formed formula follows the syntax rules of its logical language.",
"All birds fly: for all x, Bird(x) -> Flies(x).",
"Every man respects his parent: for all x, Man(x) -> Respects(x, Parent(x)).",
"Some boys play cricket: there exists x, Boy(x) ^ Plays(x, Cricket).",
"Not all students like both subjects: not(for all x, Student(x) -> Likes(x,Maths) ^ Likes(x,Science))."],None,None),
(56,"Knowledge and its types",[
"Knowledge is the collection of facts, rules, and relationships used for reasoning.",
"Declarative knowledge states what is true, such as facts about places or objects.",
"Procedural knowledge describes how to perform a task or execute a method.",
"Heuristic knowledge provides practical rules of thumb that guide efficient decisions.",
"Meta-knowledge concerns other knowledge, while structural knowledge describes relationships."],None,None),
(57,"Forward chaining vs backward chaining",[
"Forward chaining starts from known facts, whereas backward chaining starts from a goal.",
"Forward chaining is data-driven, whereas backward chaining is goal-driven.",
"Forward chaining repeatedly fires rules whose conditions are already satisfied.",
"Backward chaining asks which rules could prove the goal and then proves their premises.",
"Forward suits monitoring; backward suits diagnosis and focused question answering."],None,(["Basis","Forward chaining","Backward chaining"],[
["Starting point","Known facts","A query or goal"],["Direction","Data-driven","Goal-driven"],["Rule use","Fire rules with true premises","Find rules that can prove the goal"],["Stops when","Goal found or no rule can fire","Facts prove goal or all alternatives fail"],["Best suited","Monitoring and prediction","Diagnosis and question answering"]])),
(58,"Deductive reasoning vs inductive reasoning",[
"Deduction moves from general rules to a specific conclusion.",
"Induction moves from repeated specific observations to a general rule.",
"A valid deduction is certain when its premises are true.",
"An inductive conclusion is probable and can change when new evidence appears.",
"Deduction proves Ram is mortal; induction predicts tomorrow's sunrise from past sunrises."],None,(["Basis","Deductive reasoning","Inductive reasoning"],[
["Direction","General -> specific","Specific -> general"],["Evidence","Rules and stated premises","Observed examples or patterns"],["Certainty","Certain if valid and premises are true","Probable, not guaranteed"],["Purpose","Prove a consequence","Form a hypothesis or prediction"],["Example","All men die; Ram is a man; Ram dies","The sun rose daily; it will likely rise tomorrow"]])),
(59,"Short notes",[
"Bidirectional search runs from start and goal simultaneously until the frontiers meet.",
"DFID repeats depth-limited DFS with limits 0, 1, 2, ... and combines BFS completeness with DFS memory use.",
"A crisp set has membership 0 or 1, while a fuzzy set allows any membership value from 0 to 1.",
"Bayes theorem updates belief after evidence: P(H|E) = P(E|H)P(H)/P(E).",
"Supervised learning learns a predictive mapping from labelled input-output examples."],None,(["Basis","Crisp set","Fuzzy set"],[
["Membership","Only 0 or 1","Any value from 0 to 1"],["Boundary","Sharp and exact","Gradual and flexible"],["Interpretation","Fully outside or fully inside","Partial membership allowed"],["Logic","Binary truth","Degree of truth"],["Example","Age >= 18 is adult","A person may be tall to degree 0.7"]])),
(60,"Important comparisons",[
"BFS uses a queue and is shortest-path complete; DFS uses a stack and less memory.",
"Greedy best-first uses f=h; A* uses f=g+h and can be optimal with admissible h.",
"Supervised learning uses labelled targets; unsupervised learning discovers structure in unlabelled data.",
"Minimax checks game choices; alpha-beta pruning skips branches without changing the final choice.",
"Propositional logic represents whole statements; FOL adds objects, relations, variables, and quantifiers."],None,(["Comparison","First method","Second method"],[
["BFS vs DFS","Queue; level order; shortest unweighted path","Stack; depth first; lower memory; not always shortest"],["Best-first vs A*","f=h; fast but not generally optimal","f=g+h; optimal with admissible h"],["Supervised vs unsupervised","Labelled data; predicts targets","Unlabelled data; finds patterns"],["Minimax vs alpha-beta","Examines the game tree","Prunes useless branches; same final result"],["Propositional vs FOL","Whole true/false statements","Objects, relations, all/some"]])),
(61,"Heuristics and the 8-puzzle solution",[
"A heuristic estimates how far a puzzle state is from the goal.",
"Here h equals the number of numbered tiles that are not in their goal positions.",
"At each step, compare legal moves and choose the successor with the lowest h value.",
"For the given puzzle, the blank moves Up, Up, Left, Down, and Right.",
"The goal arrangement is therefore reached in five moves."],"search",None),
(62,"BFS and DFS search trees from S to G",[
"Use alphabetical order when several unvisited neighbours are available.",
"BFS visit order is S, A, C, B, D, E, G.",
"The BFS goal path is S -> A -> D -> G.",
"DFS visit order is S, A, B, D, C, E, G.",
"The DFS goal path is S -> A -> B -> D -> E -> G."],"tree",(["Method","Visit order","Goal path"],[
["BFS","S, A, C, B, D, E, G","S -> A -> D -> G"],["DFS","S, A, B, D, C, E, G","S -> A -> B -> D -> E -> G"]])),
(63,"Genetic Algorithm: maximise f(x)=x^2 for 0 <= x <= 31",[
"A genetic algorithm evolves a population using selection, crossover, and mutation.",
"Encode each x from 0 to 31 as a five-bit chromosome from 00000 to 11111.",
"The fitness function is x^2, so larger x values receive stronger selection preference.",
"Crossover mixes selected parents and mutation occasionally flips a bit to preserve variation.",
"The optimum is x=31, chromosome 11111, with maximum fitness f(x)=961."],"ga",None),
(64,"Water-jug problem: 8 L, 5 L, and 3 L",[
"Represent a state as the amounts currently held in the 8 L, 5 L, and 3 L jugs.",
"Start at (8,0,0) and pour only until a source is empty or a destination is full.",
"The sequence is (8,0,0) -> (3,5,0) -> (3,2,3) -> (6,2,0).",
"Continue (6,2,0) -> (6,0,2) -> (1,5,2) -> (1,4,3).",
"Finally pour the 3 L jug into the 8 L jug to reach (4,4,0)."],None,(["Step","8 L jug","5 L jug","3 L jug","Action"],[
["0","8","0","0","Start"],["1","3","5","0","8 L -> 5 L"],["2","3","2","3","5 L -> 3 L"],["3","6","2","0","3 L -> 8 L"],["4","6","0","2","5 L -> 3 L"],["5","1","5","2","8 L -> 5 L"],["6","1","4","3","5 L -> 3 L"],["7","4","4","0","3 L -> 8 L; done"]])),
]


def mcq_table(items, cols=8):
    cells=[P(f"<b>{q}.</b> {a}") for q,a in items]
    rows=[cells[i:i+cols] for i in range(0,len(cells),cols)]
    while len(rows[-1])<cols: rows[-1].append("")
    t=Table(rows,colWidths=[(A4[0]-32*mm)/cols]*cols)
    t.setStyle(TableStyle([("GRID",(0,0),(-1,-1),0.45,colors.HexColor("#91A4B3")),("ROWBACKGROUNDS",(0,0),(-1,-1),[colors.white,PALE]),("ALIGN",(0,0),(-1,-1),"CENTER"),("VALIGN",(0,0),(-1,-1),"MIDDLE"),("TOPPADDING",(0,0),(-1,-1),6),("BOTTOMPADDING",(0,0),(-1,-1),6)]))
    return t


story=[]
story += [Spacer(1,25*mm), Paragraph("AI Semester Answers",styles["CoverTitle"]), Paragraph("Five-Point Revision Guide",styles["CoverTitle"]), Spacer(1,5*mm), HRFlowable(width="45%",thickness=2,color=GOLD,spaceBefore=5,spaceAfter=14), Paragraph("Every theory answer is rewritten as exactly five concise one-line points. Comparison questions use tables, and key visual topics include clear diagrams.",styles["CoverSub"]), Spacer(1,18*mm), MiniDiagram("agent",height=34*mm), Spacer(1,18*mm), Paragraph("Questions 1-77 | Theory answers 25-64",styles["CoverSub"]), Paragraph("Prepared from the supplied AI question bank",styles["CoverSub"]), PageBreak()]

story += [Paragraph("Part A - MCQ Answer Key (Q1-24)",styles["Part"])]
answers1=list(zip(range(1,25),"d a d c a c a a b a a d d d a a a c d b a d a d".split()))
story += [mcq_table(answers1), Spacer(1,4*mm), Paragraph("Quick recall: Q9 unsupervised learning uses no output labels; Q18 greedy search uses f(n)=h(n); Q19 A* is complete and optimal under the usual conditions.",styles["Callout"]), Spacer(1,3*mm), Paragraph("Part B - Theory and Problems (Q25-64)",styles["Part"])]

for n,title,pts,diagram,tabledata in Q:
    block=[Paragraph(f"Q{n}. {title}",styles["Question"])] + bullets(pts)
    if tabledata:
        headers,rows=tabledata
        if n==64: widths=[13*mm,16*mm,16*mm,16*mm,90*mm]
        elif len(headers)==5: widths=[30*mm,28*mm,40*mm,31*mm,34*mm]
        elif len(headers)==3: widths=[34*mm,61*mm,61*mm]
        else: widths=None
        block += [Spacer(1,2*mm), comparison(headers,rows,widths)]
    if diagram:
        block += [Spacer(1,2*mm), MiniDiagram(diagram)]
    block += [Spacer(1,3*mm)]
    story.append(KeepTogether(block))

story += [PageBreak(), Paragraph("Part C - MCQ Answer Key (Q65-77)",styles["Part"])]
answers2=list(zip(range(65,78),"d b b d a a c b a c b a c".split()))
story += [mcq_table(answers2,7), Spacer(1,5*mm), Paragraph("Quick recall: path cost is the cost of the solution; computer vision concerns sight; BFS space is O(b^d); same-value neighbours form a plateau; game search commonly uses minimax.",styles["Callout"]), Spacer(1,10*mm), Paragraph("End of Revision Guide",styles["CoverTitle"]), Paragraph("Use the five points as answer skeletons, then add examples or diagrams when a longer response is required.",styles["CoverSub"])]

doc=NumberedDocTemplate(str(OUT))
doc.build(story)
print(OUT)
